import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BLOCK1_WIN, buildReplayBuffer } from './replay-fixture';
import { arena, report, stream } from './wot-fixture';
import { getLocalBattleDebrief } from '../main/coach/local-coach';
import { hasBattleCoach } from '../renderer/utils/battleStatus';
import { completion } from '../shared/utils/training';
import { closeDb, getDb } from '../main/services/db';
import { indexedReplay } from '../main/services/replay-parser';
import { startDiagnostics, trace, saveReport } from '../main/services/diagnostics';
import { scanReplayDirectory, resetScanState } from '../main/services/replay-scan';
import { getSessionReview } from '../main/services/session-review';
import { cacheRoot, detectReplayDirectory, readLocalCache } from '../main/services/wot-cache';
import { getPlayerTankStats, type WgTankStat } from '../main/services/wargaming';
import { clearMemCache } from '../main/services/wg-data';
import { saveSnapshot } from '../main/services/repos/tank-snapshots-repo';
import { saveWgDataCache } from '../main/services/repos/api-cache-repo';

const wg = vi.hoisted(() => ({ configuredKey: '', wgConfiguration: 'offline-qa' }));
vi.mock('../main/services/wg-mode', () => wg);
vi.mock('../main/services/wargaming', () => ({ getPlayerTankStats: vi.fn() }));
vi.mock('electron', () => ({ app: { getPath: () => root, isPackaged: false } }));

const config = { accountId: 42, region: 'EU', replaysDir: '', username: 'FakeSecretPlayer', autoRefresh: true };
const goal = { key: 'test:T7', name: 'T7', kind: 'damage' as const, target: 1100, title: 'Damage', instruction: 'Deal damage' };
const started = new Date(2026, 10, 17, 12).getTime();
let root: string, cache: string, file: string;
let log: ReturnType<typeof startDiagnostics>;
const poll = () => trace('replays:scan', () => scanReplayDirectory(config));
const review = () => getSessionReview(42, { period: 'last' }, new Date(started + 3600000), 'EU');

beforeEach(async () => {
  root = fs.mkdtempSync(join(tmpdir(), 'hd żółć '));
  vi.stubEnv('APPDATA', join(root, 'AppData', 'Roaming'));
  config.replaysDir = join(root, 'steamapps', 'common', 'World of Tanks', 'eu', 'Moje powtórki');
  fs.mkdirSync(config.replaysDir, { recursive: true });
  cache = cacheRoot(config.replaysDir)!;
  expect(cache.startsWith(root)).toBe(true);
  file = join(config.replaysDir, '20261117_1200_private.wotreplay');
  log = startDiagnostics(root, '1.2.3', 'test');
  await log.control({ action: 'verbose', area: 'all', next: false });
});

afterEach(async () => {
  await log.flush();
  resetScanState(config.accountId);
  closeDb();
  clearMemCache();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(getPlayerTankStats).mockReset();
  wg.configuredKey = '';
  fs.rmSync(root, { force: true, recursive: true });
});

function replay(minute = 0, full = false, tank = 7, override = {}, map = 'Mines') {
  const setup = {
    playerID: 42, playerName: config.username, playerVehicle: 'test:T' + tank, serverName: 'EU1',
    clientVersionFromExe: '2, 4, 2, 0', dateTime: '17.11.2026 12:' + String(minute).padStart(2, '0') + ':00',
    gameplayID: 'ctf', mapDisplayName: map, battleType: 1,
    vehicles: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [100 + i, {}])),
  };
  return buildReplayBuffer(setup, full ? { ...BLOCK1_WIN, arenaUniqueID: String(900 + minute),
    personal: { [tank]: { ...BLOCK1_WIN.personal['112233'], accountDBID: 42, typeCompDescr: tank } }, ...override } : undefined);
}

function dossierName(owner = config.username, domain = 'eu') {
  const identity = 'LOGIN.P1.WORLDOFTANKS.' + domain + ':20014;' + owner.toLowerCase() + ';PlayerAccount';
  const bits = Array.from(Buffer.from(identity), byte => byte.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g)!.map(chunk => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(chunk.padEnd(5, '0'), 2)]).join('') + '.dat';
}

function dossier(at: number, battles: number, damage: number, name = dossierName()) {
  const dir = join(cache, 'dossier_cache');
  fs.mkdirSync(dir, { recursive: true });
  const raw = Buffer.alloc(256);
  raw.set([117, 0, 72, 0, 56, 0]);
  raw.writeUInt32LE(battles, 128);
  raw.writeUInt32LE(3, 132);
  raw.writeUInt32LE(battles - 3, 136);
  raw.writeUInt32LE(damage, 160);
  const bytes = stream([24, new Map([[[2, 7], [started / 1000 + at, raw]]])]);
  fs.writeFileSync(join(dir, name), bytes);
}

function checkCoach(ready: boolean) {
  const [battle] = review().rows;
  expect(hasBattleCoach(battle)).toBe(ready);
  expect(completion(battle, goal)).toBe(ready ? true : null);
  const analyze = () => getLocalBattleDebrief(config.accountId, battle.arenaId, config.region);
  if (!ready) {
    expect(analyze).toThrow('complete battle result');
    return;
  }
  expect(battle).toMatchObject({ tankKey: 'test:T7', mapName: 'Mines', result: 'win' });
  const result = analyze();
  expect(result.rowId).toBe(battle.id);
  expect(result.summary).toContain('T7 on Mines');
  expect(result.summary).toContain(battle.damage.toLocaleString('en-US') + ' damage');
}

it('recovers offline from counters and then a late garage report after restart, with one traceable row', async () => {
  const control = join(config.replaysDir, 'control.wotreplay');
  fs.writeFileSync(control, replay(0, true));
  dossier(360, 10, 20000);
  expect(await poll()).toMatchObject({ added: 1, pending: 0 });
  fs.writeFileSync(file, replay(10));
  fs.writeFileSync(join(config.replaysDir, 'temp.wotreplay'), replay(12, true, 8));
  expect(await poll()).toMatchObject({ added: 1, pending: 1 });
  const id = review().rows[0].id;
  expect(review().rows[0].result).toBe('incomplete');
  checkCoach(false);
  dossier(720, 10, 20000);
  expect((await poll()).backfilled).toBe(0);
  dossier(980, 11, 21337);
  expect(await poll()).toMatchObject({ added: 0, backfilled: 1 });
  expect(review().rows[0]).toMatchObject({ id, source: 'dossier', statsEstimated: true, damage: 1337 });
  expect(review().reports.battles).toBe(1);
  expect(review().combined.battles).toBe(2);
  checkCoach(false);

  closeDb();
  fs.renameSync(file, join(config.replaysDir, 'Kopia po restarcie.WOTREPLAY'));
  const folder = join(cache, 'battle_results', 'test');
  fs.mkdirSync(folder, { recursive: true });
  const result = join(folder, arena + '.dat');
  const bytes = report(undefined, started / 1000 + 625);
  fs.writeFileSync(result, bytes.subarray(0, -30));
  expect((await poll()).backfilled).toBe(0);
  fs.writeFileSync(result, bytes);
  expect(await poll()).toMatchObject({ added: 0, backfilled: 1 });
  expect(await poll()).toMatchObject({ added: 0, backfilled: 0 });
  expect(review().rows[0]).toMatchObject({ id, source: 'report', statsEstimated: false, damage: 1200, arenaId: String(arena) });
  expect(review().reports.battles).toBe(2);
  expect(review().combined.totalDamage).toBe(4700);
  checkCoach(true);
  expect(getPlayerTankStats).not.toHaveBeenCalled();

  const target = join(root, 'report.txt');
  await log.flush();
  await saveReport(target, log.report());
  const text = fs.readFileSync(target, 'utf8');
  for (const code of ['saved-setup', 'temp-unmatched', 'wg-unavailable', 'counters-unchanged', 'garage-incomplete',
    'saved-dossier', 'saved-garage', 'scan-complete', 'game=2.4.2.0']) expect(text).toContain(code);
  const transitions = text.split('\n').filter(line => /saved-(setup|garage|dossier) /.test(line) && line.includes('time=12:10'));
  expect(transitions.length).toBeGreaterThanOrEqual(3);
  const labels = transitions.map(line => line.match(/\bB\d+\b/)?.[0]);
  expect(labels[0]).toBeTruthy();
  expect(new Set(labels).size).toBe(1);
  const local = fs.readFileSync(join(root, 'diagnostics.jsonl'), 'utf8');
  for (const privateValue of [config.username, config.replaysDir, 'Moje powtórki', '20261117_1200_private',
    dossierName(), String(arena)]) expect(text + local).not.toContain(privateValue);
});

it.each([7, 8])('does not attach a temp file overwritten by the next battle on tank %d', async tank => {
  fs.writeFileSync(file, replay());
  fs.writeFileSync(join(config.replaysDir, 'temp.wotreplay'), replay(3, true, tank));
  expect(await poll()).toMatchObject({ pending: 1, backfilled: 0 });
  const id = review().rows[0].id;
  fs.writeFileSync(file, replay(0, true).subarray(0, -20));
  expect((await poll()).backfilled).toBe(0);
  expect(review().rows).toMatchObject([{ id, result: 'incomplete' }]);
  fs.writeFileSync(file, replay(0, true));
  expect(await poll()).toMatchObject({ added: 0, backfilled: 1 });
  expect(review().rows).toMatchObject([{ id, result: 'win', damage: 3500 }]);
  expect(log.report()).toContain('replay-incomplete');
  checkCoach(true);
});

it('distinguishes an absent directory, an empty directory, denied access, unknown formats and unrelated owners', () => {
  readLocalCache(config);
  expect(log.report()).toContain('garage-missing');
  expect(log.report()).not.toContain('garage-empty');
  const folder = join(cache, 'battle_results');
  fs.mkdirSync(folder, { recursive: true });
  readLocalCache(config);
  expect(log.report()).toContain('garage-empty');
  const real = fs.readdirSync;
  const denied = vi.spyOn(fs, 'readdirSync').mockImplementationOnce(() => {
    throw Object.assign(new Error('C:\\private\\'+config.username), { code: 'EACCES' });
  });
  readLocalCache(config);
  denied.mockRestore();
  expect(fs.readdirSync).toBe(real);
  expect(log.report()).toContain('garage-denied');
  fs.writeFileSync(join(folder, arena + '.dat'), report(11));
  dossier(0, 20, 20000, dossierName('OtherPlayer'));
  dossier(0, 20, 20000, dossierName(config.username, 'com'));
  expect(readLocalCache(config)).toEqual({ reports: [], dossiers: [] });
  expect(log.report()).toContain('garage-format');
  expect(log.report()).toContain('dossier-owner');
  expect(log.report()).not.toContain(config.username);
  dossier(0, 20, 20000, dossierName().toLowerCase());
  expect(readLocalCache(config).dossiers).toHaveLength(1);
  expect(readLocalCache({ ...config, region: 'ASIA' }).dossiers).toHaveLength(0);
});

it('retries a locked header on the next poll and uses a cached dictionary on the first local game', async () => {
  saveWgDataCache(42, [], { 7: { tank_id: 7, name: 'Tank', tag: 'T7' } }, 'EU');
  dossier(-30, 10, 18000);
  await poll();
  fs.writeFileSync(file, replay());
  const read = fs.openSync;
  const lock = vi.spyOn(fs, 'openSync').mockImplementation((path, flags, mode) => {
    if (path === file) throw Object.assign(new Error('private data'), { code: 'EBUSY' });
    return read(path, flags, mode);
  });
  expect(await poll()).toMatchObject({ errors: 1, added: 0 });
  lock.mockRestore();
  expect(log.report()).toContain('replay-busy');
  expect(await poll()).toMatchObject({ errors: 0, added: 1, pending: 1 });
  dossier(350, 11, 18421);
  expect((await poll()).backfilled).toBe(1);
  expect(review().rows).toMatchObject([{ source: 'dossier', damage: 421 }]);
});

it('retries unavailable and stale WG responses, then records exactly one confirmed delta', async () => {
  wg.configuredKey = 'fake-private-key';
  const clock = vi.spyOn(Date, 'now').mockReturnValue(started + 15000);
  const stats = { account_id: 42, tank_id: 7, all: {
    battles: 10, wins: 3, losses: 7, draws: 0, damage_dealt: 21000, survived_battles: 1, frags: 5,
    spotted: 10, dropped_capture_points: 0, xp: 800, radio_assisted_damage: 150, track_assisted_damage: 0,
  } } as WgTankStat;
  saveWgDataCache(42, [stats], { 7: { tank_id: 7, name: 'Tank', tag: 'T7' } }, 'EU');
  saveSnapshot(42, 7, { capturedAt: started - 10000, battles: 10, wins: 3, losses: 7, draws: 0,
    damageDealt: 21000, survivedBattles: 1, frags: 5, spotted: 10, droppedCapturePoints: 0, xp: 800, assistedDamage: 150 }, 'EU');
  const api = vi.mocked(getPlayerTankStats);
  api.mockRejectedValueOnce(new Error('private-url?key=fake-private-key'))
    .mockResolvedValueOnce({ tankStats: [stats], partial: false })
    .mockResolvedValueOnce({ tankStats: [{ ...stats, all: { ...stats.all, battles: 11, losses: 8, damage_dealt: 22001 } }], partial: false });
  fs.writeFileSync(file, replay());
  expect(await poll()).toMatchObject({ added: 1, pending: 1 });
  expect(await poll()).toMatchObject({ added: 0, backfilled: 0 });
  expect(api).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(started + 75000);
  expect((await poll()).backfilled).toBe(0);
  clock.mockReturnValue(started + 135000);
  expect((await poll()).backfilled).toBe(1);
  expect(api).toHaveBeenCalledTimes(3);
  expect(review().rows).toMatchObject([{ source: 'wg', damage: 1001, statsEstimated: true }]);
  expect(review().reports.battles).toBe(0);
  checkCoach(false);
  const text = log.report();
  for (const code of ['wg-retry', 'counters-unchanged', 'saved-wg']) expect(text).toContain(code);
  expect(text).not.toContain('fake-private-key');
});

it('does not use a legacy WG baseline whose region was never recorded', async () => {
  wg.configuredKey = 'fake-private-key';
  const stats = { account_id: 42, tank_id: 7, all: {
    battles: 20, wins: 9, losses: 11, draws: 0, damage_dealt: 35000, survived_battles: 2, frags: 5,
    spotted: 10, dropped_capture_points: 0, xp: 1800, radio_assisted_damage: 150, track_assisted_damage: 0,
  } } as WgTankStat;
  saveWgDataCache(42, [stats], { 7: { tank_id: 7, name: 'Tank', tag: 'T7' } }, 'EU');
  saveSnapshot(42, 7, { capturedAt: started - 10000, battles: 19, wins: 9, losses: 10, draws: 0,
    damageDealt: 34000, survivedBattles: 2, frags: 5, spotted: 10, droppedCapturePoints: 0, xp: 800, assistedDamage: 150 });
  vi.mocked(getPlayerTankStats).mockResolvedValueOnce({ tankStats: [stats], partial: false });
  fs.writeFileSync(file, replay());
  expect(await poll()).toMatchObject({ added: 1, pending: 1, backfilled: 0 });
  expect(review().rows).toMatchObject([{ result: 'incomplete', statsEstimated: false }]);
});

it('follows a custom Steam library from the known registry without searching arbitrary subfolders', () => {
  const local = process.platform === 'win32' ? join(root, 'Steam') : join(root, '.local', 'share', 'Steam');
  const registry = join(local, 'steamapps', 'libraryfolders.vdf');
  fs.mkdirSync(join(local, 'steamapps'), { recursive: true });
  const selected = join(root, 'Drugi dysk', 'Gry Łódź');
  const replays = join(selected, 'steamapps', 'common', 'World of Tanks', 'eu', 'replays');
  fs.mkdirSync(replays, { recursive: true });
  fs.writeFileSync(registry, '"libraryfolders"\n{\n\t"path"\t' + JSON.stringify(selected) + '\n}');
  expect(detectReplayDirectory({ platform: process.platform, home: root, env: { ProgramFiles: root } })).toBe(replays);
});

function garage(at: number) {
  const folder = join(cache, 'battle_results');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(join(folder, arena + '.dat'), report(undefined, started / 1000 + at));
}

it.each([7, 8])('does not give a garage result to the newest of two possible starts on tank %d', async tank => {
  fs.writeFileSync(file, replay());
  fs.writeFileSync(join(config.replaysDir, 'another.wotreplay'), replay(1, false, tank));
  garage(25);
  expect(await poll()).toMatchObject({ added: 2, pending: 2, backfilled: 0 });
  expect(review().rows.every(b => !hasBattleCoach(b))).toBe(true);
  expect(log.report()).toContain('garage-ambiguous');
});

it.each(['missing', 'busy', 'other unknown tank'])('keeps the ambiguous start when its replay cannot be read (%s)', async issue => {
  fs.writeFileSync(join(config.replaysDir, 'control.wotreplay'), replay(0, true, 7, {}, 'Lakeville'));
  fs.writeFileSync(file, replay(10, false, issue === 'other unknown tank' ? 8 : 7));
  fs.writeFileSync(join(config.replaysDir, 'next.wotreplay'), replay(11, false, 7, {}, 'Prokhorovka'));
  garage(625);
  expect(await poll()).toMatchObject({ added: 3, pending: 2, backfilled: 0 });
  const starts = review().rows.slice(0, 2);
  expect(starts.map(b => b.mapName)).toEqual(['Prokhorovka', 'Mines']);
  if (issue === 'busy') {
    const read = fs.openSync;
    vi.spyOn(fs, 'openSync').mockImplementation((path, flags, mode) => {
      if (path === file) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
      return read(path, flags, mode);
    });
  } else {
    fs.unlinkSync(file);
    closeDb();
  }
  expect(await poll()).toMatchObject({ added: 0, backfilled: 0, errors: issue === 'busy' ? 1 : 0 });
  expect(review().rows.slice(0, 2)).toMatchObject(starts.map(b => ({ id: b.id, result: 'incomplete' })));
  expect(review().rows.slice(0, 2).some(hasBattleCoach)).toBe(false);
  expect(log.report()).not.toContain('saved-garage');
});

it('a missing replay on a known different vehicle cannot claim a garage result', async () => {
  fs.writeFileSync(join(config.replaysDir, 'control.wotreplay'), replay(0, true, 8));
  fs.writeFileSync(file, replay(10, false, 8));
  fs.writeFileSync(join(config.replaysDir, 'next.wotreplay'), replay(11));
  expect(await poll()).toMatchObject({ added: 3, pending: 2, backfilled: 0 });
  fs.unlinkSync(file);
  garage(625);
  expect(await poll()).toMatchObject({ added: 0, backfilled: 1 });
  expect(review().rows.slice(0, 2)).toMatchObject([
    { tankKey: 'test:T7', source: 'report', damage: 1200 },
    { tankKey: 'test:T8', result: 'incomplete' },
  ]);
  checkCoach(true);
});

it('does not give a garage result to a different known vehicle with the same roster', async () => {
  fs.writeFileSync(file, replay(0, true, 8));
  fs.writeFileSync(join(config.replaysDir, 'next.wotreplay'), replay(10, false, 8));
  garage(625);
  expect(await poll()).toMatchObject({ added: 2, pending: 1, backfilled: 0 });
  expect(review().rows[0]).toMatchObject({ result: 'incomplete', tankKey: 'test:T8' });
  expect(log.report()).toContain('garage-mismatch');
});

it.each([
  { 7: { ...BLOCK1_WIN.personal['112233'], accountDBID: 42, typeCompDescr: 7, damageDealt: undefined } },
  { 7: null }, null,
])('checks the arena ID before recovering an incomplete personal result (%#)', async personal => {
  fs.writeFileSync(file, replay(0, true, 7, { personal, arenaUniqueID: String(arena + 1n) }));
  garage(25);
  fs.writeFileSync(join(config.replaysDir, 'temp.wotreplay'), replay(0, true));
  expect(await poll()).toMatchObject({ added: 1, pending: 1, backfilled: 0 });
  const id = review().rows[0].id;
  checkCoach(false);
  fs.writeFileSync(file, replay(0, true, 7, { personal, arenaUniqueID: String(arena) }));
  expect(await poll()).toMatchObject({ added: 0, pending: 0, backfilled: 1 });
  expect(review().rows).toMatchObject([{ id, source: 'report', damage: 1200 }]);
  expect(log.report()).toContain('replay-incomplete');
  checkCoach(true);
});

it('distinguishes reused names across folders and replacements, then completes the right copy', async () => {
  const first = join(config.replaysDir, '1.wotreplay');
  fs.writeFileSync(first, replay());
  expect(await poll()).toMatchObject({ added: 1, pending: 1 });
  const [original] = review().rows;
  closeDb();
  config.replaysDir = join(root, 'archives');
  fs.mkdirSync(config.replaysDir);
  const next = join(config.replaysDir, '1.wotreplay');
  fs.writeFileSync(next, replay(10, false, 7, {}, 'Lakeville'));
  expect(await poll()).toMatchObject({ added: 1, pending: 1, errors: 0 });
  const [lake] = review().rows;
  expect(lake.arenaId).not.toBe(original.arenaId);
  expect(indexedReplay(config.replaysDir, 42, 'EU', lake.arenaId)).toBe('1.wotreplay');
  expect(indexedReplay(config.replaysDir, 42, 'EU', original.arenaId)).toBeUndefined();
  const copy = join(config.replaysDir, '2.wotreplay');
  fs.copyFileSync(next, copy);
  expect(await poll()).toMatchObject({ added: 0, backfilled: 0 });
  fs.writeFileSync(next, replay(20));
  expect(await poll()).toMatchObject({ added: 1, pending: 1 });
  expect(indexedReplay(config.replaysDir, 42, 'EU', lake.arenaId)).toBe('2.wotreplay');
  const [latest] = review().rows;
  fs.writeFileSync(copy, replay(10, true, 7, {}, 'Lakeville'));
  expect(await poll()).toMatchObject({ added: 0, pending: 0, backfilled: 1 });
  expect(await scanReplayDirectory(config, true)).toMatchObject({ added: 0, backfilled: 0 });
  expect(review().rows).toMatchObject([
    { id: latest.id, playedAt: started + 20 * 60000, result: 'incomplete' },
    { id: lake.id, arenaId: '910', mapName: 'Lakeville', result: 'win' },
    { id: original.id, arenaId: original.arenaId, result: 'incomplete' },
  ]);
});

it('retains a legacy partial ID and enriches its mode before a later result arrives', async () => {
  fs.writeFileSync(file, replay());
  await poll();
  const [{ id }] = review().rows;
  getDb().prepare("UPDATE battles SET arena_id = 'partial_20261117_1200_private', bonus_type = NULL WHERE id = ?").run(id);
  closeDb();
  expect(await poll()).toMatchObject({ added: 0, backfilled: 1 });
  expect(review().rows).toMatchObject([{ id, arenaId: 'partial_20261117_1200_private', bonusType: 1 }]);
  expect(await poll()).toMatchObject({ added: 0, backfilled: 0 });
  garage(25);
  expect(await poll()).toMatchObject({ added: 0, backfilled: 1 });
  expect(review().rows).toMatchObject([{ id, arenaId: String(arena), source: 'report' }]);
});

it('requires a matching header and a scan, then keeps the analysis without the files', async () => {
  const scan = () => scanReplayDirectory({ ...config, autoRefresh: false }, true);
  fs.writeFileSync(file, replay());
  expect(await scan()).toMatchObject({ added: 1, pending: 1 });
  const id = review().rows[0].id;
  expect((await scan()).backfilled).toBe(0);
  checkCoach(false);

  garage(25);
  // Opening the session only reads SQLite, even with a complete file now present.
  checkCoach(false);
  fs.unlinkSync(file);
  expect((await scan()).backfilled).toBe(0);
  checkCoach(false);
  fs.writeFileSync(file, replay());
  expect((await scan()).backfilled).toBe(1);
  checkCoach(true);
  closeDb();
  fs.unlinkSync(file);
  fs.unlinkSync(join(cache, 'battle_results', arena + '.dat'));
  expect(await scan()).toMatchObject({ added: 0, backfilled: 0 });
  expect(review().rows).toMatchObject([{ id, playedAt: started, damage: 1200, source: 'report' }]);
  checkCoach(true);
});

it('opens a matching temporary result but does not score a cached vehicle mismatch', async () => {
  saveWgDataCache(42, [], { 8: { tank_id: 8, name: 'Tank', tag: 'T8' } }, 'EU');
  fs.writeFileSync(file, replay(0, false, 8));
  garage(25);
  expect(await poll()).toMatchObject({ added: 1, pending: 1, backfilled: 0 });
  fs.writeFileSync(join(config.replaysDir, 'temp.wotreplay'), replay(0, true, 8));
  expect(await poll()).toMatchObject({ added: 0, backfilled: 1 });
  const [b] = review().rows;
  expect(b).toMatchObject({ source: 'replay', tankKey: 'test:T8', result: 'win', damage: 3500 });
  expect(getLocalBattleDebrief(42, b.arenaId, 'EU').rowId).toBe(b.id);
  expect(log.report()).toContain('saved-temp');
});

it('a rejected temporary result cannot overwrite another saved arena', async () => {
  const personal = { 7: { ...BLOCK1_WIN.personal['112233'], accountDBID: 42, typeCompDescr: 7, damageDealt: 454 } };
  fs.writeFileSync(file, replay(0, true, 7, { personal }, 'Prokhorovka'));
  expect(await poll()).toMatchObject({ added: 1, backfilled: 0 });
  fs.unlinkSync(file);
  fs.writeFileSync(join(config.replaysDir, 'another.wotreplay'), replay());
  fs.writeFileSync(join(config.replaysDir, 'temp.wotreplay'), replay(0, true));
  expect(await poll()).toMatchObject({ added: 1, pending: 1, backfilled: 0 });
  const unchanged = [
    { mapName: 'Mines', result: 'incomplete' },
    { mapName: 'Prokhorovka', result: 'win', damage: 454 },
  ];
  expect(review().rows).toMatchObject(unchanged);
  fs.renameSync(join(config.replaysDir, 'temp.wotreplay'), file);
  expect(await poll()).toMatchObject({ added: 0, backfilled: 0 });
  expect(review().rows).toMatchObject(unchanged);
});
