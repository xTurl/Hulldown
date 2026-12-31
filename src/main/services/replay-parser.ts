import fs from 'fs';
import { createHash } from 'node:crypto';
import { diag } from './diagnostics';
import { fileIssue, readIssues, type ReadIssue } from './recovery-log';
import path from 'path';
import type { BattleRecord, DetectedPlayer, ReplayFolderInfo } from '../../shared/types';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { formatTankName } from '../../shared/utils/vehicles';
import { readReplayEvidence, type ReplayEvidence } from './replay-evidence';

export { formatTankName };

// Old partial_<filename> values remain valid history anchors. New recordings
// have no arena ID yet, so use the same setup fields as reconciliation.
export const PENDING_PREFIX = 'partial_v2:';

export type ParsedBattle = Omit<BattleRecord, 'id' | 'accountId'> & {
  playerAccountId?: number;
  playerName?: string;
  region?: string;
  vehicleIds?: string[];
  /** A readable result ID can veto a different garage or temporary result
   * even when a missing counter prevents importing the result itself. */
  resultArenaId?: string;
  replayEvidence?: ReplayEvidence;
  gameVersion?: string;
};

const BATTLE_TYPE_LABELS: Record<string, string> = {
  ctf:        'Standard',
  assault:    'Assault',
  encounter:  'Encounter',
  domination: 'Frontline',
  fallout:    'Steel Hunter',
  ranked:     'Ranked',
  epic:       'Grand Battle',
};

export function battleTypeLabel(gameplayID: string) {
  return Object.hasOwn(BATTLE_TYPE_LABELS, gameplayID) ? BATTLE_TYPE_LABELS[gameplayID] : gameplayID;
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** WoT stores ammunition and consumable costs as either a scalar or a list. */
function sumCost(value: unknown): number {
  const values = Array.isArray(value) ? value : [value ?? 0];
  return values.every(count) ? values.reduce((total, cost) => total + cost, 0) : NaN;
}

// Frontline writes one entry per vehicle and a separate avatar summary.
// The first numeric key in a JS object has no relation to the starting tank.
function frontlineTotals(vehicles: Record<string, unknown>[]) {
  const sum = (field: string, optional = false) => vehicles.reduce((total, row) => {
    const value = row[field] ?? (optional ? 0 : undefined);
    return count(value) ? total + value : NaN;
  }, 0);
  const costs = (field: string) => vehicles.reduce((total, row) => total + sumCost(row[field]), 0);
  const health = vehicles.map(row => row.health);
  return {
    team: vehicles[0].team,
    health: health.every(Number.isSafeInteger) ? Number(health.some(value => Number(value) > 0)) : NaN,
    damageDealt: sum('damageDealt'), damageAssistedRadio: sum('damageAssistedRadio'),
    damageAssistedTrack: sum('damageAssistedTrack'), kills: sum('kills'), shots: sum('shots'),
    directEnemyHits: sum('directEnemyHits'), piercings: sum('piercings'), spotted: sum('spotted'),
    droppedCapturePoints: sum('droppedCapturePoints'), lifeTime: sum('lifeTime'),
    damageReceived: sum('damageReceived', true), damageBlockedByArmor: sum('damageBlockedByArmor', true),
    xp: sum('xp', true), credits: sum('credits', true), autoRepairCost: sum('autoRepairCost', true),
    autoLoadCost: costs('autoLoadCost'), autoEquipCost: costs('autoEquipCost'),
  };
}

export function replayDate(text: string): number | undefined {
  const parts = /^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(text);
  if (!parts) return;
  const [day, month, year, hour, minute, second] = parts.slice(1).map(Number);
  // Check the components before accepting JavaScript's calendar rollover.
  const date = new Date(year, month - 1, day, hour, minute, second);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day ||
      date.getHours() !== hour || date.getMinutes() !== minute || date.getSeconds() !== second) return;
  return date.getTime();
}

// Hard ceiling for a single replay JSON block. Real block0/block1 payloads are
// well under 5 MB — a larger declared size means a corrupted (or malicious)
// header, and blindly Buffer.alloc'ing it could exhaust memory.
const MAX_BLOCK_SIZE = 32 * 1024 * 1024;

/** A nickname, vehicle ID or the active profile does not establish replay ownership. */
function replayOwner(playerId: unknown, personalId?: unknown): number | undefined {
  // A replay resumed mid-battle can have a zero header ID. Only the
  // personal result can supply the account in that case.
  const id = playerId === 0 ? personalId : playerId ?? personalId;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return undefined;
  return personalId != null && id !== personalId ? undefined : id;
}

/**
 * Reads a length-prefixed data block (4-byte LE size followed by payload).
 * Null indicates a short read. Undefined indicates an invalid declared size.
 */
function readSizedBlock(fd: number, sizeOffset: number): Buffer | null | undefined {
  const sizeBuf = Buffer.alloc(4);
  if (fs.readSync(fd, sizeBuf, 0, 4, sizeOffset) !== 4) return null;
  const size = sizeBuf.readUInt32LE(0);
  if (size === 0 || size > MAX_BLOCK_SIZE) return undefined;
  const buf = Buffer.alloc(size);
  if (fs.readSync(fd, buf, 0, size, sizeOffset + 4) !== size) return null;
  return buf;
}

// Only Random Battles and Frontline have supported result formats. Older files
// without a mode can still go into the library, never the Random statistics.
function unsupportedMode(mode: number | undefined) {
  return mode !== undefined && mode !== 1 && mode !== 27;
}

/** Undefined means an unsupported mode, null means a read failure. */
export function parseReplay(filePath: string, issue?: (reason: ReadIssue) => void): ParsedBattle | null | undefined {
  // WoT's original names include both the event vehicle and the Battle Royale map.
  if (/_SH_\d+_br_battle_city\d+\.wotreplay$/i.test(path.basename(filePath))) return undefined;
  function reject(reason: ReadIssue) { issue?.(reason); return null; }
  let fd = -1;
  try {
    fd = fs.openSync(filePath, 'r');

    const headerBuf = Buffer.alloc(8);
    if (fs.readSync(fd, headerBuf, 0, 8, 0) !== 8) return reject('incomplete');
    const numBlocks = headerBuf.readUInt32LE(4);
    if (numBlocks === 0) return reject('incomplete'); // empty file

    // Read block 0 (battle setup)
    const block0Buf = readSizedBlock(fd, 8);
    if (!block0Buf) return reject(block0Buf === null ? 'incomplete' : 'format');
    const block0 = JSON.parse(block0Buf.toString('utf-8'));

    // Event results need not have teams, vehicles or even the same JSON layout.
    const mode = count(block0?.battleType) ? block0.battleType : undefined;
    if (unsupportedMode(mode)) return undefined;
    if (mode == null && (block0?.gameplayID === 'fallout' ||
        (typeof block0?.playerVehicle === 'string' && /_SH$/i.test(block0.playerVehicle)))) return undefined;

    if (typeof block0?.dateTime !== 'string' || typeof block0.playerVehicle !== 'string' || !block0.playerVehicle.trim()) return reject('format');
    const playedAt = replayDate(block0.dateTime);
    if (playedAt == null) return reject('format');
    const gameplayID = typeof block0.gameplayID === 'string' ? block0.gameplayID : '';
    const version = [block0.clientVersionFromExe, block0.clientVersionFromXml].flatMap(value => {
      if (typeof value !== 'string') return [];
      const match = /^v?\.?\s*(\d{1,3}(?:\.\d{1,3}){3})(?:\s|$)/i.exec(value.replace(/,\s*/g, '.'));
      return match ? [match[1]] : [];
    })[0];
    const setup = {
      ...(version && { gameVersion: version }),
      playedAt,
      playerName: typeof block0.playerName === 'string' ? block0.playerName.trim() : undefined,
      region: typeof block0.serverName === 'string' ? regionFromServer(block0.serverName) : undefined,
      tankKey: block0.playerVehicle as string,
      tankName: formatTankName(block0.playerVehicle),
      mapName: normalizeMapName(typeof block0.mapDisplayName === 'string' ? block0.mapDisplayName : ''),
      battleType: battleTypeLabel(gameplayID),
    };

    // An unsupported result schema may still have a matching garage report.
    // Keep the setup for reconciliation, never count missing fields as scored zeros.
    function incomplete(playerAccountId?: number, bonusType?: number): ParsedBattle {
      const start = [playerAccountId, setup.region, playedAt, setup.tankKey, setup.mapName, setup.battleType, bonusType];
      return {
        ...setup, playerAccountId, bonusType,
        vehicleIds: block0.vehicles && typeof block0.vehicles === 'object' && !Array.isArray(block0.vehicles)
          ? Object.keys(block0.vehicles).sort() : [],
        arenaId: PENDING_PREFIX + createHash('sha256').update(JSON.stringify(start)).digest('hex'),
        result: 'incomplete',
        damage: 0, assist: 0, kills: 0, shots: 0, hits: 0, pens: 0,
        spotted: 0, xp: 0, credits: 0, survived: false, duration: 0,
        droppedCapture: 0, damageReceived: 0, damageBlocked: 0,
        repairCost: 0, netCredits: 0, markOfMastery: 0, marksOnGun: 0,
        lifeTime: 0, achievements: [],
        abandoned: true, statsEstimated: false,
      };
    }
    if (mode === 27) setup.battleType = 'Frontline';
    if (numBlocks < 2) return incomplete(replayOwner(block0.playerID), mode);

    // Read block 1 (battle results)
    const block1Buf = readSizedBlock(fd, 12 + block0Buf.length);
    if (block1Buf === null) {
      // WoT can set the block count before the last write completes.
      issue?.('incomplete');
      return incomplete(replayOwner(block0.playerID), mode);
    }
    if (!block1Buf) return reject('format');
    // JS numbers lose the last digits of an unquoted uint64 arena ID.
    const block1 = JSON.parse(block1Buf.toString('utf-8').replace(
      /("arenaUniqueID"\s*:\s*)(\d{16,})(?=\s*[,}])/g, '$1"$2"',
    ));

    fs.closeSync(fd);
    fd = -1;

    const result = Array.isArray(block1) ? block1[0] : block1;
    const common = result?.common ?? {};
    const bonusType = count(common.bonusType) ? common.bonusType : mode;
    if (unsupportedMode(bonusType)) return undefined;
    if ([result, result?.personal, result?.common].some(v => v != null && (typeof v !== 'object' || Array.isArray(v))))
      return reject('format');
    const vehicles = Object.keys(result?.personal ?? {}).filter(key => key !== 'avatar').map(key => result.personal[key]);
    if (vehicles.some(v => v != null && (typeof v !== 'object' || Array.isArray(v)))) return reject('format');
    const playerAccountId = replayOwner(block0.playerID, vehicles.find(v => v?.accountDBID != null)?.accountDBID);
    // A conflicting or unrecognized marker cannot confirm a Random result.
    if (bonusType === 1 && ((block0.battleType != null && mode !== 1) ||
        (common.bonusType != null && common.bonusType !== 1))) return reject('format');
    if (bonusType === 27) setup.battleType = 'Frontline';
    const multi = vehicles.length > 1;
    if (multi && (!playerAccountId || vehicles.some(v => replayOwner(playerAccountId, v?.accountDBID) !== playerAccountId)))
      return incomplete();
    if (multi && bonusType !== 27) return reject('format');
    const arenaId = Number.isSafeInteger(result?.arenaUniqueID) || (typeof result?.arenaUniqueID === 'string' && result.arenaUniqueID)
      ? String(result.arenaUniqueID) : undefined;
    // A missing vehicle must not turn a multi-vehicle game into a single-tank score.
    if (!vehicles.length || vehicles.some(v => v == null || (multi && v.team == null))) {
      issue?.('incomplete');
      return { ...incomplete(playerAccountId, bonusType), resultArenaId: arenaId };
    }
    if (multi && vehicles.some(v => v.team !== vehicles[0].team)) return reject('format');
    const personal = multi ? frontlineTotals(vehicles) : vehicles[0];
    const counters = [
      personal.damageDealt, personal.damageAssistedRadio, personal.damageAssistedTrack,
      personal.kills, personal.shots, personal.directEnemyHits, personal.piercings,
      personal.spotted, personal.droppedCapturePoints,
    ];
    // Reject malformed optional fields before one array can invalidate a whole
    // batch of positional SQLite bindings. Missing core counters still permit
    // a later repair from the garage, but never a scored result.
    const loadCost = sumCost(personal.autoLoadCost);
    const equipCost = sumCost(personal.autoEquipCost);
    const optional = [
      personal.xp, personal.credits, personal.damageReceived, personal.damageBlockedByArmor,
      personal.autoRepairCost, personal.markOfMastery, personal.marksOnGun, loadCost, equipCost,
    ];
    if (optional.some(value => value != null && !count(value)) ||
        (personal.team != null && ![1, 2].includes(personal.team)) ||
        (common.winnerTeam != null && ![0, 1, 2].includes(common.winnerTeam))) return reject('format');
    const netCredits = (personal.credits ?? 0) - (personal.autoRepairCost ?? 0) - loadCost - equipCost;
    if (!Number.isSafeInteger(netCredits)) return reject('format');
    const tankId = count(personal.typeCompDescr) && personal.typeCompDescr > 0 ? personal.typeCompDescr : undefined;
    if (!Number.isSafeInteger(personal.health) || personal.team == null || common.winnerTeam == null ||
        !counters.every(count) || !count(personal.damageAssistedRadio + personal.damageAssistedTrack) ||
        !arenaId) {
      issue?.('incomplete');
      return { ...incomplete(playerAccountId, bonusType), tankId, resultArenaId: arenaId };
    }
    const positiveSeconds = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
    const duration = positiveSeconds(common.duration);
    const replayEvidence = !multi && playerAccountId && bonusType === 1
      ? readReplayEvidence(personal, playerAccountId, result.vehicles, block1[1], duration) : undefined;
    return {
      ...setup, playerAccountId, bonusType,
      ...(replayEvidence && { replayEvidence }),
      ...(multi ? { vehicleCount: vehicles.length, tankName: 'Multiple vehicles' } : {}),
      tankId,
      source: 'replay',
      arenaId,
      result: common.winnerTeam === 0 ? 'draw' : common.winnerTeam === personal.team ? 'win' : 'loss',
      damage: personal.damageDealt,
      assist: personal.damageAssistedRadio + personal.damageAssistedTrack,
      stunAssist: count(personal.damageAssistedStun) ? personal.damageAssistedStun : undefined,
      kills: personal.kills,
      shots: personal.shots,
      hits: personal.directEnemyHits,
      pens: personal.piercings,
      spotted: personal.spotted,
      xp:          personal.xp                         ?? 0,
      credits:     personal.credits                    ?? 0,
      survived:       personal.health > 0,
      duration,
      droppedCapture: personal.droppedCapturePoints,
      damageReceived: personal.damageReceived          ?? 0,
      damageBlocked:  personal.damageBlockedByArmor    ?? 0,
      repairCost:     personal.autoRepairCost          ?? 0,
      ammoCost: loadCost, consumableCost: equipCost,
      netCredits,
      markOfMastery:  personal.markOfMastery           ?? 0,
      marksOnGun:     personal.marksOnGun              ?? 0,
      lifeTime:       positiveSeconds(personal.lifeTime),
      achievements:   Array.isArray(personal.achievements) ? personal.achievements.filter(count) : [],
      abandoned: false, statsEstimated: false,
    };
  } catch (error) {
    return reject(error instanceof SyntaxError ? 'format' : fileIssue(error));
  } finally {
    if (fd >= 0) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

// Canonical definition lives in shared/types (renderer-facing via IPC)
export type { DetectedPlayer } from '../../shared/types';

export function regionFromServer(serverName: string): string | undefined {
  const s = serverName.trim().toUpperCase().replace(/^WOT\s+/, '');
  if (/^EU(?:\d|\b|_)/.test(s)) return 'EU';
  if (/^(?:NA|USC|US|SA)(?:\d|\b|_)/.test(s)) return 'NA';
  if (/^(?:ASIA|SG|ANZ|HK)(?:\d|\b|_)/.test(s)) return 'ASIA';
}

function isReplay(file: string): boolean {
  const name = file.toLowerCase();
  return name.endsWith('.wotreplay') && name !== 'temp.wotreplay' && name !== 'replay_last_battle.wotreplay';
}

function ownerOf(battle: ParsedBattle | null | undefined): DetectedPlayer | null {
  if (!battle?.playerName || !battle.region || !battle.playerAccountId) return null;
  return { playerName: battle.playerName, accountId: battle.playerAccountId, region: battle.region };
}

// Legacy callers expect one player. Never silently choose between accounts.
export function detectPlayerFromReplays(replayDir: string): DetectedPlayer | null {
  let files: string[];
  try { files = fs.readdirSync(replayDir).filter(isReplay); }
  catch { return null; }
  let player: DetectedPlayer | null = null;
  for (const file of files.sort().reverse()) {
    const owner = ownerOf(parseReplay(path.join(replayDir, file)));
    if (!owner) continue;
    if (!player) player = owner;
    if (player.accountId !== owner.accountId || player.region !== owner.region) return null;
  }
  return player;
}

function yieldToApp() {
  return new Promise<void>(resolve => setImmediate(resolve));
}

// Keep just the last folder's owner index. Subsequent scans already read each
// changed replay, so the player menu needn't reopen thousands of files.
type OwnerIndex = Map<string, DetectedPlayer | null>;
interface FolderIndex {
  dir: string;
  owners: OwnerIndex;
  arenas?: Map<string, string>;
  partials?: Map<number, string | undefined>;
  // A folder preview is not an import. Only a completed scan for this
  // profile may suppress older files on the next poll.
  imported?: { accountId: number; region?: string; startedAt: number; settled: Set<string> };
}
let scanned: FolderIndex | undefined;

/** Source names stay in the main process. Revalidate file contents on each open. */
export function indexedReplay(dir: string, accountId: number, region: string, arenaId: string, partialStart?: number) {
  if (scanned?.dir !== dir || scanned.imported?.accountId !== accountId || scanned.imported.region !== region) return;
  return scanned.arenas?.get(arenaId) ?? (partialStart == null ? undefined : scanned.partials?.get(partialStart));
}

export async function inspectReplayFolder(dir: string): Promise<ReplayFolderInfo> {
  let names: string[];
  try { names = await fs.promises.readdir(dir); }
  catch (error) {
    diag('scan', 'folder-' + fileIssue(error), 'error');
    switch ((error as NodeJS.ErrnoException).code) {
      case 'ENOENT': throw new Error('Folder not found. Check the path or use Browse.', { cause: error });
      case 'ENOTDIR': throw new Error('Choose the replays folder, not an individual file.', { cause: error });
      default: throw new Error('Cannot read this folder. Check its permissions or choose another folder.', { cause: error });
    }
  }
  const files = names.filter(isReplay).sort().reverse();
  const summary: ReplayFolderInfo = {
    players: [], errors: 0, unverified: 0, unsupported: 0, files: files.length,
    lastOnly: !files.length && names.some(name => name.toLowerCase() === 'replay_last_battle.wotreplay'),
  };
  const owners: OwnerIndex = new Map();
  const players = new Map<string, ReplayFolderInfo['players'][number]>();
  const reports = new Set<string>();
  const completed = new Set<string>();
  const pending = new Map<string, ReplayFolderInfo['players'][number]>();
  for (const [i, file] of files.entries()) {
    if (i && i % 100 === 0) await yieldToApp();
    const battle = parseReplay(path.join(dir, file));
    if (battle === undefined) { summary.unsupported++; continue; }
    if (!battle) { summary.errors++; continue; }
    const owner = ownerOf(battle);
    owners.set(file, owner);
    if (!owner?.accountId) { summary.unverified++; continue; }
    const key = owner.region + ':' + owner.accountId;
    let player = players.get(key);
    if (!player) {
      player = { ...owner, accountId: owner.accountId, reports: 0, pending: 0 };
      players.set(key, player);
    }
    const start = JSON.stringify([key, battle.playedAt, battle.tankKey, battle.mapName, battle.battleType]);
    if (battle.result === 'incomplete') pending.set(start, player);
    else {
      completed.add(start);
      const id = key + ':' + battle.arenaId;
      if (!reports.has(id)) player.reports++;
      reports.add(id);
    }
  }
  for (const [start, player] of pending) if (!completed.has(start)) player.pending++;
  summary.players = Array.from(players.values());
  diag('scan', 'inspect-folder', summary.errors ? 'warn' : files.length ? 'ok' : 'empty',
    { count: summary.players.length, total: summary.files, errors: summary.errors, unverified: summary.unverified, lastOnly: summary.lastOnly });
  scanned = { dir, owners };
  return summary;
}

export async function detectAllPlayersFromReplays(dir: string): Promise<DetectedPlayer[]> {
  if (scanned?.dir !== dir) {
    try { return (await inspectReplayFolder(dir)).players; }
    catch { return []; }
  }
  const players = new Map<string, DetectedPlayer>();
  for (const p of scanned.owners.values()) {
    if (p) players.set(p.region + ':' + p.accountId, p);
  }
  return Array.from(players.values());
}

export interface ScanResult {
  added: number;
  skipped: number;
  errors: number;
  errorFiles?: string[];
  directoryFailure?: ReturnType<typeof fileIssue>;
  /** Subset of skipped files whose account ID was missing, invalid or inconsistent. */
  unverified?: number;
}

/**
 * WoT names replays like "20250120_1543_usa-M48A5_42_karelia.wotreplay".
 * Returns the timestamp encoded in the filename, or 0 if the pattern doesn't match.
 */
function extractFilenameDate(filename: string): number {
  const m = filename.match(/^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})_/);
  if (!m) return 0;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
}

export async function scanReplays(
  replayDir: string,
  accountId: number,
  knownArenaIds: Set<string>,
  onBatch: (battles: (ParsedBattle & { accountId: number })[]) => void,
  sinceMs?: number,
  region?: string,
): Promise<ScanResult> {
  const startedAt = Date.now();
  const result: ScanResult = { added: 0, skipped: 0, errors: 0 };
  let files: string[];
  try {
    const allFiles = await fs.promises.readdir(replayDir);
    files = allFiles.filter(isReplay);
    const lastOnly = !files.length && allFiles.some(file => file.toLowerCase() === 'replay_last_battle.wotreplay');
    diag('scan', 'replay-files', files.length ? 'detail' : 'empty', { count: files.length, lastOnly });
  } catch (error) {
    diag('scan', 'folder-' + fileIssue(error), 'error');
    return { ...result, directoryFailure: fileIssue(error) };
  }
  const issues = readIssues('replay');
  let newestVersion: string | undefined;
  let latest = 0, incomplete = 0;

  const batch: (ParsedBattle & { accountId: number })[] = [];

  const previous = scanned?.dir === replayDir ? scanned : undefined;
  const last = previous?.imported;
  const arenas = new Map<string, string>();
  const partials = new Map<number, string | undefined>();
  const knownFiles = new Map(Array.from(previous?.arenas ?? [], ([arena, file]) => [file, arena]));
  const settled = new Set<string>();
  const owners: OwnerIndex = new Map();
  for (const [i, file] of files.entries()) {
    // Foreign, duplicate and unreadable files cost time too.
    if (i && i % 100 === 0) await yieldToApp();
    const filePath = path.join(replayDir, file);
    if (sinceMs !== undefined && last?.accountId === accountId && last.region === region && last.settled.has(file)) {
      const fileDate = extractFilenameDate(file);
      if (fileDate && fileDate < sinceMs) {
        try {
          const stat = fs.statSync(filePath);
          if (Math.max(stat.mtimeMs, stat.ctimeMs) < last.startedAt) {
            owners.set(file, previous?.owners.get(file) ?? null);
            const arena = knownFiles.get(file);
            if (arena) arenas.set(arena, file);
            settled.add(file);
            continue;
          }
        } catch {
          // A file can be replaced during enumeration. Give the parser a chance.
        }
      }
    }

    const parsed = parseReplay(filePath, issues.add);
    if (parsed === undefined) {
      issues.add('unsupported-mode');
      result.skipped++;
      settled.add(file);
      continue;
    }
    if (!parsed) {
      result.errors++;
      if (result.errors <= 3) (result.errorFiles ??= []).push(file);
      continue;
    }
    owners.set(file, ownerOf(parsed));
    // A copy of an unresolved battle can be the first file WoT completes.
    if (parsed.result !== 'incomplete' || parsed.playerAccountId !== accountId) settled.add(file);
    if (knownArenaIds.has(parsed.arenaId)) { issues.add('duplicate'); result.skipped++; continue; }

    if (parsed.playerAccountId !== accountId || (region && region !== parsed.region)) {
      issues.add(parsed.playerAccountId !== accountId ? 'owner' : 'region');
      if (parsed.playerAccountId === undefined) result.unverified = (result.unverified ?? 0) + 1;
      result.skipped++;
      continue;
    }

    if (parsed.gameVersion && parsed.playedAt > latest) {
      newestVersion = parsed.gameVersion;
      latest = parsed.playedAt;
    }
    if (parsed.result === 'incomplete') {
      incomplete++;
      partials.set(parsed.playedAt, partials.has(parsed.playedAt) ? undefined : file);
    }
    knownArenaIds.add(parsed.arenaId);
    arenas.set(parsed.arenaId, file);
    batch.push({ ...parsed, accountId });
    result.added++;

    if (batch.length >= 100) {
      onBatch([...batch]);
      batch.length = 0;
    }
  }

  if (batch.length > 0) onBatch(batch);
  issues.report();
  diag('scan', 'replay-blocks', newestVersion || incomplete ? 'ok' : 'detail', {
    total: result.added, incomplete, unverified: result.unverified ?? 0,
    ...(newestVersion && { game: newestVersion }), durationMs: Date.now() - startedAt,
  });
  scanned = { dir: replayDir, owners, arenas, partials, imported: { accountId, region, startedAt, settled } };
  return result;
}
