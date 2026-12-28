import { diag } from './diagnostics';
import { fileIssue } from './recovery-log';
import { lstat, open, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import type { AppConfig } from '../../shared/types';
import { MINUTE } from '../../shared/utils/time';

export interface LoggedGame {
  loadedAt: number;
  startedAt?: number;
  destroyedAt?: number;
}

export interface VehicleUpdate {
  at: number;
  tankId: number;
  count: number;
  damage: number;
  assist: number;
  credits: number;
  netCredits: number;
}

export interface BattleLog {
  games: LoggedGame[];
  updates: VehicleUpdate[];
  changed: boolean;
}

// Logs can include unrelated login data. Retain only numeric observations in
// memory. Never evaluate Python literals, log source text or forward it to IPC.
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_LINE = 128 * 1024;
const MAX_EVENTS = 512;
interface Cursor extends BattleLog {
  file: string;
  owner: number;
  region: string;
  ino: number;
  size: number;
  modified: number;
  offset: number;
  boundary?: number;
  skipping: boolean;
  owned: boolean;
  current?: LoggedGame;
}
let cursor: Cursor | undefined;

function vehicleUpdate(at: number, tankId: number, fields: string): VehicleUpdate | undefined {
  const values = new Map<string, string>();
  for (const match of fields.matchAll(/'(\w+)': \{([^{}]*)\}/g)) {
    if (values.has(match[1])) return;
    values.set(match[1], match[2]);
  }
  const scalar = (key: string) => Number(/^'value': (-?\d+)$/.exec(values.get(key) ?? '')?.[1]);
  const count = scalar('battle_cnt');
  const credits = scalar('income_credits'), netCredits = scalar('net_credits');
  const total = (key: string) => {
    const pair = /(?:^|, )'value': \((\d+(?:\.\d+)?), (\d+)\)$/.exec(values.get(key) ?? '');
    if (!pair || Number(pair[2]) !== count) return NaN;
    const value = Number(pair[1]) * count;
    return Math.abs(value - Math.round(value)) < 0.00001 ? Math.round(value) : NaN;
  };
  const damage = total('average_damage'), assist = total('help_damage');
  if (![count, credits, netCredits, damage, assist, tankId].every(Number.isSafeInteger) ||
      count < 1 || count > MAX_EVENTS || credits < 0 || netCredits > credits || tankId <= 0) return;
  return { at, tankId, count, damage, assist, credits, netCredits };
}

// Only the Random per-vehicle block has the right scope. The WTR and overall
// day dictionaries on the same line can contain identical field names.
function vehicleUpdates(body: string, at: number): VehicleUpdate[] {
  const marker = "'sessionStats': {1: {";
  const random = body.indexOf(marker);
  if (random < 0) return [];
  const key = "'vehDayStat': {";
  const start = body.indexOf(key, random);
  const end = body.indexOf("}, 'dayStat': {", start);
  if (start < 0 || end < 0) return [];
  // Reject a vehicle section in a later mode or an unrelated dictionary.
  let depth = 0;
  for (let i = random + marker.length; i < start; i++) {
    if (body[i] === '{') depth++;
    if (body[i] === '}' && --depth < 0) return [];
  }
  if (depth !== 0) return [];
  const rows = body.slice(start + key.length, end);
  const vehicle = /(\d+): \{((?:[^{}]|\{[^{}]*\})*)\}/y;
  const found = new Map<number, VehicleUpdate>();
  while (vehicle.lastIndex < rows.length) {
    const match = vehicle.exec(rows);
    if (!match) return [];
    const id = Number(match[1]);
    if (found.has(id)) return [];
    const value = vehicleUpdate(at, id, match[2]);
    if (value) found.set(id, value);
    if (vehicle.lastIndex === rows.length) break;
    if (!rows.startsWith(', ', vehicle.lastIndex)) return [];
    vehicle.lastIndex += 2;
  }
  return [...found.values()];
}

const header = /^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3})\] \[INFO\] \[Main\] \[SCRIPT\] /;
function inspect(state: Cursor, line: string) {
  const match = header.exec(line);
  if (!match) return;
  const body = line.slice(match[0].length);
  if (body.startsWith('[Account] showGUI')) {
    state.owned = Number(/'databaseID': (\d+)[,}]/.exec(body)?.[1]) === state.owner;
    state.current = undefined;
    return;
  }
  if (!state.owned) return;
  const at = Date.parse(match[1].replace(' ', 'T'));
  if (!Number.isFinite(at)) return;
  if (body.startsWith('[Avatar] log battle loading finished, arena period: ')) {
    state.current = undefined;
    if (body.endsWith('period: 1')) {
      state.current = { loadedAt: at };
      state.games.push(state.current);
      if (state.games.length > MAX_EVENTS) state.games.shift();
      state.changed = true;
    }
  } else if (body.startsWith('[gui.shared.personality] onClientUpdate: diff = ') && body.includes("'vehDayStat'")) {
    const updates = vehicleUpdates(body, at);
    if (!updates.length) return;
    state.updates.push(...updates);
    if (state.updates.length > MAX_EVENTS) state.updates.splice(0, state.updates.length - MAX_EVENTS);
    state.changed = true;
  } else if (state.current) {
    const game = state.current;
    if (at < game.loadedAt || at > game.loadedAt + 16 * MINUTE) return;
    if (body.startsWith('[BattleReplay] BattleReplay.onReplayTerminated')) {
      // The recording ends when leaving for the garage, even mid-battle.
      state.current = undefined;
    } else if (!game.startedAt && body.startsWith('[gui.battle_control.controllers.prebattle_highlights.') &&
        body.includes('[PBH] Time left before current period ends:')) {
      const remaining = Number(/ends: (\d+(?:\.\d+)?) seconds$/.exec(body)?.[1]);
      if (!(remaining >= 0 && at + remaining * 1000 <= game.loadedAt + MINUTE)) {
        state.current = undefined;
        return;
      }
      game.startedAt = at + remaining * 1000;
      state.changed = true;
    } else if (game.startedAt && !game.destroyedAt && at > game.startedAt &&
        body === '[AvatarInputHandler.kill_cam_modes] [LookAtKillerMode] LookAtKillerMode is Enabled') {
      game.destroyedAt = at;
      state.changed = true;
    }
  }
}

// A restart can truncate and refill the same inode between polls. Check the
// previous boundary without keeping any bytes of the user's log in memory.
async function boundary(handle: FileHandle, size: number) {
  const buf = Buffer.alloc(Math.min(256, size));
  const { bytesRead } = await handle.read(buf, 0, buf.length, size - buf.length);
  return bytesRead === buf.length ? crc32(buf) : undefined;
}

export async function readBattleLog(config: AppConfig, full = false): Promise<BattleLog> {
  const started = Date.now();
  const empty = { games: [], updates: [], changed: false };
  const file = join(config.replaysDir, '..', 'game.log');
  try {
    const stat = await lstat(file);
    if (!stat.isFile()) {
      diag('recovery', 'log-not-file', 'skip');
      cursor = undefined;
      return empty;
    }
    const previous = cursor;
    const reuse = !full && previous && previous.file === file && previous.owner === config.accountId &&
      previous.region === config.region && previous.ino === stat.ino && previous.size <= stat.size &&
      (previous.size < stat.size || previous.modified === stat.mtimeMs) && stat.size - previous.offset <= MAX_BYTES;
    const fresh = (): Cursor => ({
      ...empty, file, owner: config.accountId, region: config.region, ino: stat.ino,
      size: 0, modified: 0, offset: Math.max(0, stat.size - MAX_BYTES), owned: false, skipping: stat.size > MAX_BYTES,
    });
    let state = reuse ? previous : fresh();
    state.changed = false;
    if (stat.size !== state.size) {
      const handle = await open(file, 'r');
      try {
        if (state.size && await boundary(handle, state.size) !== state.boundary) state = fresh();
        const buffer = Buffer.allocUnsafe(512 * 1024);
        while (state.offset < stat.size) {
          const length = Math.min(buffer.length, stat.size - state.offset);
          const { bytesRead } = await handle.read(buffer, 0, length, state.offset);
          if (!bytesRead) break;
          const part = buffer.subarray(0, bytesRead);
          let pos = 0;
          for (let nl = part.indexOf(10); nl !== -1; nl = part.indexOf(10, pos)) {
            if (!state.skipping && nl - pos <= MAX_LINE) inspect(state, part.toString('utf8', pos, nl).trimEnd());
            state.skipping = false;
            pos = nl + 1;
          }
          // Re-read an unterminated line on the next chunk or poll.
          if (!pos && bytesRead <= MAX_LINE) break;
          if (!pos) state.skipping = true;
          state.offset += pos || bytesRead;
        }
        state.boundary = await boundary(handle, stat.size);
      } finally { await handle.close(); }
      state.size = stat.size;
      state.modified = stat.mtimeMs;
    }
    cursor = state;
    diag('recovery', 'log-read', state.changed ? 'ok' : 'detail', {
      games: state.games.length, updated: state.updates.length, owner: state.owned,
      partial: state.offset < state.size, durationMs: Date.now() - started,
    });
    return { games: state.games, updates: state.updates, changed: state.changed };
  } catch (error) {
    const issue = fileIssue(error);
    diag('recovery', 'log-' + issue, issue === 'missing' ? 'empty' : 'warn');
    // WoT can rotate or lock the file during a scan. Replay import still works.
    cursor = undefined;
    return empty;
  }
}
