import fs from 'node:fs';
import { diag } from './diagnostics';
import { fileIssue, readIssues } from './recovery-log';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import type { AppConfig, BattleRecord, CounterCombat } from '../../shared/types';
import type { ParsedBattle } from './replay-parser';
import { readWotData, requireData } from './wot-binary';
import type { TankStatSnapshot } from './repos/tank-snapshots-repo';

const STEAM_ID = '1407200';
const LIMIT = 2 * 1024 * 1024;
interface Installation {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
}

function installation(): Installation {
  return { platform: process.platform, home: os.homedir(), env: process.env };
}

function steamRoots({ platform, env, home }: Installation) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const defaults = platform === 'win32'
    ? [env['ProgramFiles(x86)'], env.ProgramFiles].flatMap(root => root ? [paths.join(root, 'Steam')] : [])
    : ['.local/share/Steam', '.steam/steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam']
      .map(root => paths.join(home, root));
  const roots = new Set(defaults.map(root => paths.join(root, 'steamapps')));
  // Read only the library registry and known game paths. Never walk the disk.
  for (const root of [...roots]) {
    try {
      const file = paths.join(root, 'libraryfolders.vdf');
      for (const [, value] of readBounded(file).toString().matchAll(/^\s*"path"\s+"([^"\r\n]+)"/gm)) {
        const library = value.replaceAll('\\\\', '\\');
        if (paths.isAbsolute(library) && !/^[\\/]{2}/.test(library)) roots.add(paths.join(library, 'steamapps'));
        if (roots.size >= 32) break;
      }
    } catch (error) {
      if (fileIssue(error) !== 'missing') diag('scan', 'steam-registry', 'detail');
    }
  }
  return roots;
}

export function detectReplayDirectory(system = installation()): string | null {
  const win = system.platform === 'win32';
  const paths = win ? path.win32 : path.posix;
  const games = Array.from(steamRoots(system), dir => paths.join(dir, 'common', 'World of Tanks'));
  if (win) {
    for (const name of ['World_of_Tanks_EU', 'World_of_Tanks', 'World_of_Tanks_NA', 'World_of_Tanks_ASIA']) {
      games.push(paths.join(system.env.SystemDrive || 'C:', 'Games', name));
    }
  }
  for (const game of games) {
    for (const region of ['eu', 'na', 'asia', '']) {
      const dir = paths.join(game, region, 'replays');
      try {
        if (fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
          diag('scan', 'detect-folder', 'ok', { steam: game.includes('steamapps') });
          return dir;
        }
      } catch (error) {
        diag('scan', 'detect-' + fileIssue(error), 'warn');
      }
    }
  }
  diag('scan', 'detect-folder', 'empty');
  return null;
}

function protonCache(library: string) {
  return path.posix.join(library, 'compatdata', STEAM_ID, 'pfx', 'drive_c', 'users', 'steamuser',
    'AppData', 'Roaming', 'Wargaming.net', 'WorldOfTanks');
}

export function cacheRoot(replaysDir: string, system = installation()): string | undefined {
  if (system.platform === 'win32') {
    // WGC and Steam both use the roaming profile, even on a different game drive.
    const roaming = system.env.APPDATA || path.win32.join(system.home, 'AppData', 'Roaming');
    return path.win32.join(roaming, 'Wargaming.net', 'WorldOfTanks');
  }
  let ancestor = path.posix.resolve(replaysDir);
  while (path.posix.dirname(ancestor) !== ancestor) {
    if (path.posix.basename(ancestor) === 'steamapps') return protonCache(ancestor);
    ancestor = path.posix.dirname(ancestor);
  }
}

// A moved replay directory can be outside Steam. Use a single unambiguous
// installed prefix. Multiple Linux aliases for one directory count once.
function installedPrefix() {
  const roots = new Set<string>();
  for (const library of steamRoots(installation())) {
    try { roots.add(fs.realpathSync(protonCache(library))); }
    catch (error) {
      if (fileIssue(error) !== 'missing') diag('recovery', 'prefix-' + fileIssue(error), 'warn');
    }
  }
  if (roots.size === 1) return [...roots][0];
  if (roots.size > 1) diag('recovery', 'prefix-ambiguous', 'skip', { count: roots.size });
}

// Dossier files are named after the login server and nickname, in Base32.
function dossierOwner(file: string, config: AppConfig): boolean {
  const bytes: number[] = [];
  let bits = 0, acc = 0;
  for (const c of file.slice(0, -4).toUpperCase().replace(/=+$/, '')) {
    const n = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    if (n < 0) return false;
    acc = (acc << 5) | n;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >>> bits) & 255);
    }
  }
  if (bits >= 5 || (acc & ((1 << bits) - 1))) return false;
  const [server, name, kind, extra] = Buffer.from(bytes).toString().split(';');
  if (extra != null) return false;
  const domain = ({ EU: 'eu', NA: 'com', ASIA: 'asia' } as Record<string, string>)[config.region];
  return !!name && name.toLowerCase() === config.username.trim().toLowerCase() && kind === 'PlayerAccount'
    && !!domain && server.split(':')[0].toLowerCase().endsWith('.worldoftanks.' + domain);
}

function entries(dir: string, issues: ReturnType<typeof readIssues>) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); }
  catch (error) { issues.add(fileIssue(error)); return; }
}

function readBounded(file: string) {
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd);
    requireData(stat.isFile() && stat.size <= LIMIT);
    const data = Buffer.alloc(stat.size);
    if (fs.readSync(fd, data, 0, data.length, 0) !== data.length) {
      throw Object.assign(new Error('Short read'), { code: 'SHORT_READ' });
    }
    return data;
  } finally { fs.closeSync(fd); }
}

export interface LocalReport {
  accountId: number;
  vehicleIds: string[];
  start: number;
  stats: Pick<BattleRecord, 'arenaId' | 'tankId' | 'result' | 'damage' | 'assist' | 'kills' |
    'shots' | 'hits' | 'pens' | 'spotted' | 'xp' | 'credits' | 'survived' | 'duration' |
    'droppedCapture' | 'damageReceived' | 'damageBlocked' | 'repairCost' | 'netCredits' | 'ammoCost' | 'consumableCost' |
    'markOfMastery' | 'marksOnGun' | 'lifeTime' | 'achievements'>;
}

function numberOf(value: unknown): number {
  requireData(typeof value === 'number' && Number.isSafeInteger(value));
  return value;
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function numbers(value: unknown): number[] {
  if (value === null) return [];
  requireData(Array.isArray(value) && value.length < 256);
  return value.filter(n => n !== null).map(numberOf);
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
  const accountId = p[65], start = common[2];
  requireData(positiveInteger(accountId) && positiveInteger(tankId) && positiveInteger(start) && Number.isSafeInteger(start * 1000));
  const player = players.get(accountId);
  requireData(Array.isArray(player) && player[6] === p[69]);
  // This layout omits default personal counters and team 1 as None.
  const n = (i: number) => numberOf(p[i] ?? 0);
  const team = p[69] ?? 1, winner = numberOf(common[3]);
  requireData([1, 2].includes(team) && [0, 1, 2].includes(winner));
  const ammoCost = numbers(p[225]).reduce((a, b) => a + b, 0);
  const consumableCost = numbers(p[226]).reduce((a, b) => a + b, 0);
  const ids = [...teams.keys()];
  requireData(ids.every(positiveInteger));
  return {
    accountId, vehicleIds: ids.map(String).sort(), start: start * 1000,
    stats: {
      arenaId, tankId, result: winner === 0 ? 'draw' : winner === team ? 'win' : 'loss',
      damage: n(19), assist: n(23) + n(24), kills: n(70), shots: n(12), hits: n(14),
      pens: n(17), spotted: n(71), xp: n(4), credits: n(3), survived: n(1) > 0,
      duration: numberOf(common[6] ?? 0), droppedCapture: n(43), damageReceived: n(30),
      damageBlocked: n(32), repairCost: n(224), ammoCost, consumableCost,
      netCredits: n(3) - n(224) - ammoCost - consumableCost,
      markOfMastery: n(229), marksOnGun: n(75), lifeTime: n(45), achievements: numbers(p[47]),
    },
  };
}

function matchesStart(replay: ParsedBattle, report: LocalReport) {
  return replay.bonusType === 1 && replay.playerAccountId === report.accountId &&
    Math.abs(replay.playedAt - report.start) <= 60_000 && report.vehicleIds.length === replay.vehicleIds?.length &&
    report.vehicleIds.every((id, i) => replay.vehicleIds?.[i] === id);
}

export function matchReport(replay: ParsedBattle, reports: LocalReport[], starts: Iterable<ParsedBattle> = [],
  ambiguous?: () => void): LocalReport | undefined {
  if (!replay.vehicleIds?.length || replay.bonusType !== 1) return;
  const matches = reports.filter(r => matchesStart(replay, r));
  if (!matches.length) return;
  // Check both directions before updating any rows. Otherwise the latest
  // start wins an ambiguous match simply because SQLite returned it first.
  if (matches.length > 1) { ambiguous?.(); return; }
  for (const other of starts) {
    if (other.playedAt === replay.playedAt && other.tankKey === replay.tankKey &&
        other.mapName === replay.mapName && other.battleType === replay.battleType) continue;
    if (matchesStart(other, matches[0])) { ambiguous?.(); return; }
  }
  return matches[0];
}

export type Dossier = TankStatSnapshot & {
  tankId: number;
  combat?: CounterCombat;
  timing?: { lastBattleAt: number; totalLifeTime: number };
};

// Observed layout 117. The clock moves with the variable-size block at
// index 9. Optional sections after the clock also change the file length.
function vehicleClock(data: Buffer, capturedAt: number, battles: number): Dossier['timing'] {
  const size = (index: number) => data.readUInt16LE(index * 2);
  if (size(8) !== 167 || size(9) % 6 || size(10) !== 18 || size(11) !== 9) return;
  for (let i = 3; i < 8; i++) if (size(i)) return;
  let length = 124 + size(1);
  for (let i = 2; i < 62; i++) length += size(i);
  if (length !== data.length) return;
  const offset = 419 + size(9);
  const created = data.readUInt32LE(offset) * 1000;
  const lastBattleAt = data.readUInt32LE(offset + 4) * 1000;
  const totalLifeTime = data.readUInt32LE(offset + 8);
  if (created < Date.UTC(2010, 0) || lastBattleAt < created || lastBattleAt > capturedAt ||
      totalLifeTime > battles * 900) return;
  return { lastBattleAt, totalLifeTime };
}

export function parseDossiers(data: Buffer, unknownLayout?: () => void): Dossier[] {
  const root = readWotData(data);
  requireData(Array.isArray(root) && root[0] === 24 && root[1] instanceof Map);
  const results: Dossier[] = [];
  for (const [key, value] of root[1]) {
    if (!Array.isArray(key) || key[0] !== 2) continue;
    const [ts, b] = Array.isArray(value) ? value : [];
    if (!positiveInteger(key[1]) || !positiveInteger(ts) || !Number.isSafeInteger(ts * 1000) ||
        !Buffer.isBuffer(b) || b.length < 240 || b.readUInt16LE() !== 117 ||
        b.readUInt16LE(2) !== 72 || b.readUInt16LE(4) !== 56) {
      unknownLayout?.();
      continue;
    }
    const u = (offset: number) => b.readUInt32LE(offset);
    const battles = u(128), wins = u(132), losses = u(136);
    if (!battles || wins + losses > battles || u(140) > battles) continue;
    const capturedAt = ts * 1000;
    results.push({
      tankId: key[1], capturedAt, timing: vehicleClock(b, capturedAt, battles),
      battles, wins, losses, draws: battles - wins - losses, survivedBattles: u(140),
      damageDealt: u(160), frags: u(144), spotted: u(156), droppedCapturePoints: u(172),
      xp: u(124), assistedDamage: u(200) + u(204),
      combat: { shots: u(148), hits: u(152), pens: u(228), damageReceived: u(164), damageBlocked: u(236) },
    });
  }
  return results;
}

function readCacheFile(file: string, issues: ReturnType<typeof readIssues>, parse: (data: Buffer) => void) {
  let data: Buffer;
  try { data = readBounded(file); }
  catch (error) { issues.add(fileIssue(error)); return; }
  if (data.length < 3 || (data[0] === 0x80 && data[1] === 2 && data.at(-1) !== 0x2e)) {
    issues.add('incomplete');
    return;
  }
  try { parse(data); }
  catch (error) { issues.add(fileIssue(error) === 'incomplete' ? 'incomplete' : 'format'); }
}

export function readLocalCache(config: AppConfig) {
  const reports: LocalReport[] = [], dossiers: Dossier[] = [];
  const started = Date.now();
  const local = cacheRoot(config.replaysDir);
  const root = local ?? installedPrefix();
  diag('recovery', 'cache-root', root ? 'detail' : 'empty', { fallback: !local && !!root });
  if (!root) return { reports, dossiers };
  const garage = readIssues('garage');
  const dir = path.join(root, 'battle_results');
  let garageFiles = 0;
  const readReport = (folder: string, file: fs.Dirent) => {
    if (!file.isFile() || !/^\d{1,20}\.dat$/i.test(file.name)) return;
    garageFiles++;
    readCacheFile(path.join(folder, file.name), garage, data => {
      const report = parseReport(data, file.name.slice(0, -4));
      if (report.accountId === config.accountId) reports.push(report);
      else garage.add('owner');
    });
  };
  const folders = entries(dir, garage);
  let accessible = !!folders;
  for (const folder of folders ?? []) {
    if (!folder.isDirectory()) { readReport(dir, folder); continue; }
    const sub = path.join(dir, folder.name);
    const children = entries(sub, garage);
    if (!children) accessible = false;
    for (const file of children ?? []) readReport(sub, file);
  }
  garage.report();
  if (garageFiles || accessible) diag('recovery', garageFiles ? 'garage-read' : 'garage-empty', garageFiles ? 'detail' : 'empty',
    { count: reports.length, total: garageFiles, durationMs: Date.now() - started });

  const since = Date.now();
  const cache = path.join(root, 'dossier_cache');
  const counters = readIssues('dossier');
  let files = 0, matched = 0;
  const list = entries(cache, counters);
  for (const file of list ?? []) {
    if (!file.isFile() || !/\.dat$/i.test(file.name)) continue;
    files++;
    if (!dossierOwner(file.name, config)) { counters.add('owner'); continue; }
    matched++;
    readCacheFile(path.join(cache, file.name), counters, data => {
      let unknown = false;
      for (const row of parseDossiers(data, () => { unknown = true; })) dossiers.push(row);
      if (unknown) counters.add('format');
    });
  }
  counters.report();
  if (list) diag('recovery', files ? 'dossier-read' : 'dossier-empty', files ? 'detail' : 'empty',
    { count: dossiers.length, total: files, matched, durationMs: Date.now() - since });
  return { reports, dossiers };
}
