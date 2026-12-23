import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import type { AppConfig, BattleRecord } from '../../shared/types';
import type { ParsedBattle } from './replay-parser';
import { readWotData, requireData } from './wot-binary';
import type { TankStatSnapshot } from './repos/tank-snapshots-repo';

const STEAM_ID = '1407200';
const LIMIT = 2 * 1024 * 1024;
const home = os.homedir();
const steamRoots = [
  '.local/share/Steam', '.steam/steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam',
].map(root => path.join(home, root, 'steamapps'));
for (const root of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
  if (root) steamRoots.push(path.join(root, 'Steam', 'steamapps'));
}

export function detectReplayDirectory(): string | null {
  const games = steamRoots.map(dir => path.join(dir, 'common', 'World of Tanks'));
  if (process.platform === 'win32') games.push('C:\\Games\\World_of_Tanks_EU', 'C:\\Games\\World_of_Tanks');
  for (const game of games) {
    for (const region of ['eu', 'na', 'asia', '']) {
      const dir = path.join(game, region, 'replays');
      if (fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return dir;
    }
  }
  return null;
}

export function cacheRoot(replaysDir: string): string | undefined {
  const suffix = path.join('Wargaming.net', 'WorldOfTanks');
  if (process.platform === 'win32' && process.env.APPDATA) return path.join(process.env.APPDATA, suffix);
  let ancestor = path.resolve(replaysDir);
  while (path.dirname(ancestor) !== ancestor) {
    if (path.basename(ancestor) === 'steamapps') {
      return path.join(ancestor, 'compatdata', STEAM_ID, 'pfx', 'drive_c', 'users', 'steamuser', 'AppData', 'Roaming', suffix);
    }
    ancestor = path.dirname(ancestor);
  }
}

// Dossier files are named after the login server and nickname, in Base32.
function dossierOwner(file: string, config: AppConfig): boolean {
  const bytes: number[] = [];
  let bits = 0, acc = 0;
  for (const c of path.basename(file, '.dat').replace(/=+$/, '')) {
    const n = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    if (n < 0) return false;
    acc = (acc << 5) | n;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >>> bits) & 255);
    }
  }
  const [server, name, kind] = Buffer.from(bytes).toString().split(';');
  const domain = ({ EU: 'eu', NA: 'com', ASIA: 'asia' } as Record<string, string>)[config.region];
  return !!name && name.toLowerCase() === config.username.toLowerCase() && kind === 'PlayerAccount'
    && !!domain && server.split(':')[0].endsWith('.worldoftanks.' + domain);
}

function entries(dir: string) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); }
  catch { return []; }
}

function readBounded(file: string) {
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd);
    requireData(stat.isFile() && stat.size <= LIMIT);
    const data = Buffer.alloc(stat.size);
    requireData(fs.readSync(fd, data, 0, data.length, 0) === data.length);
    return data;
  } finally { fs.closeSync(fd); }
}

export interface LocalReport {
  accountId: number;
  vehicleIds: string[];
  start: number;
  stats: Pick<BattleRecord, 'arenaId' | 'tankId' | 'result' | 'damage' | 'assist' | 'kills' |
    'shots' | 'hits' | 'pens' | 'spotted' | 'xp' | 'credits' | 'survived' | 'duration' |
    'droppedCapture' | 'damageReceived' | 'damageBlocked' | 'repairCost' | 'netCredits' |
    'markOfMastery' | 'marksOnGun' | 'lifeTime' | 'achievements'>;
}

function numberOf(value: unknown): number {
  if (value === null) return 0;
  requireData(typeof value === 'number' && Number.isSafeInteger(value));
  return value;
}

function numbers(value: unknown): number[] {
  if (value === null) return [];
  requireData(Array.isArray(value) && value.length < 256);
  return value.map(numberOf);
}

function section(value: unknown) {
  requireData(Buffer.isBuffer(value));
  return readWotData(inflateSync(value, { maxOutputLength: LIMIT }));
}

// EU 2.4.2.2 random battles. Fail closed on a different schema or match size.
export function parseReport(data: Buffer, arenaId: string): LocalReport {
  const root = readWotData(data);
  requireData(Array.isArray(root) && root[0] === 1 && Array.isArray(root[1]));
  const [id, , personal, battle] = root[1];
  requireData((typeof id === 'bigint' || typeof id === 'number') && String(id) === arenaId);
  const mine = section(personal);
  const shared = section(battle);
  requireData(mine instanceof Map && mine.size === 1 && Array.isArray(shared) && shared.length === 4);
  const [common, players, teams] = shared;
  requireData(Array.isArray(common) && common.length === 21 && common[0] === 70470436 && common[7] === 1);
  requireData(players instanceof Map && teams instanceof Map && teams.size === 30 && players.size === 30);
  const [tankId, p] = mine.entries().next().value!;
  requireData(Array.isArray(p) && p.length === 253 && p[0] === -1321852567 && tankId === p[66]);
  const accountId = numberOf(p[65]);
  requireData(players.has(accountId) && players.get(accountId)?.[6] === p[69]);
  const n = (i: number) => numberOf(p[i]);
  const team = p[69] ?? 1, winner = numberOf(common[3]);
  requireData([1, 2].includes(team) && [0, 1, 2].includes(winner));
  const costs = [...numbers(p[225]), ...numbers(p[226])].reduce((a, b) => a + b, 0);
  const ids = [...teams.keys()].map(numberOf).map(String).sort();
  return {
    accountId, vehicleIds: ids, start: numberOf(common[2]) * 1000,
    stats: {
      arenaId, tankId: numberOf(tankId), result: winner === 0 ? 'draw' : winner === team ? 'win' : 'loss',
      damage: n(19), assist: n(23) + n(24), kills: n(70), shots: n(12), hits: n(14),
      pens: n(17), spotted: n(71), xp: n(4), credits: n(3), survived: n(1) > 0,
      duration: numberOf(common[6]), droppedCapture: n(43), damageReceived: n(30),
      damageBlocked: n(32), repairCost: n(224), netCredits: n(3) - n(224) - costs,
      markOfMastery: n(229), marksOnGun: n(75), lifeTime: n(45), achievements: numbers(p[47]),
    },
  };
}

export function matchReport(replay: ParsedBattle, reports: LocalReport[]): LocalReport | undefined {
  if (replay.bonusType !== 1 || !replay.vehicleIds?.length) return;
  const matches = reports.filter(r => r.accountId === replay.playerAccountId &&
    Math.abs(replay.playedAt - r.start) <= 60_000 && r.vehicleIds.length === replay.vehicleIds?.length &&
    r.vehicleIds.every((id, i) => replay.vehicleIds?.[i] === id));
  return matches.length === 1 ? matches[0] : undefined;
}

export type Dossier = TankStatSnapshot & { tankId: number };

export function parseDossiers(data: Buffer): Dossier[] {
  const root = readWotData(data);
  requireData(Array.isArray(root) && root[0] === 24 && root[1] instanceof Map);
  const results: Dossier[] = [];
  for (const [key, value] of root[1]) {
    if (!Array.isArray(key) || key[0] !== 2 || !Array.isArray(value)) continue;
    const [ts, b] = value;
    if (!Buffer.isBuffer(b) || b.length < 240 || b.readUInt16LE() !== 117 ||
        b.readUInt16LE(2) !== 72 || b.readUInt16LE(4) !== 56) continue;
    const u = (offset: number) => b.readUInt32LE(offset);
    const battles = u(128), wins = u(132), losses = u(136);
    if (!battles || wins + losses > battles || u(140) > battles) continue;
    results.push({
      tankId: numberOf(key[1]), capturedAt: numberOf(ts) * 1000,
      battles, wins, losses, draws: battles - wins - losses, survivedBattles: u(140),
      damageDealt: u(160), frags: u(144), spotted: u(156), droppedCapturePoints: u(172),
      xp: u(124), assistedDamage: u(200) + u(204),
    });
  }
  return results;
}

export function readLocalCache(config: AppConfig) {
  const reports: LocalReport[] = [], dossiers: Dossier[] = [];
  const root = cacheRoot(config.replaysDir);
  if (!root) return { reports, dossiers };
  const dir = path.join(root, 'battle_results');
  for (const folder of entries(dir)) {
    if (!folder.isDirectory()) continue;
    for (const file of entries(path.join(dir, folder.name))) {
      if (!file.isFile() || !/^\d{1,20}\.dat$/.test(file.name)) continue;
      try {
        const report = parseReport(readBounded(path.join(dir, folder.name, file.name)), file.name.slice(0, -4));
        if (report.accountId === config.accountId) reports.push(report);
      } catch { /* Older schema or a file still being written. Retry next scan. */ }
    }
  }
  const cache = path.join(root, 'dossier_cache');
  for (const file of entries(cache)) {
    if (!file.isFile() || !file.name.endsWith('.dat') || !dossierOwner(file.name, config)) continue;
    try {
      for (const row of parseDossiers(readBounded(path.join(cache, file.name)))) dossiers.push(row);
    } catch { /* Only known dossier layouts are eligible for reconstruction. */ }
  }
  return { reports, dossiers };
}
