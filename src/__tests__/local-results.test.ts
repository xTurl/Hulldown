import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readBattleLog } from '../main/services/battle-log';
import { closeDb, getDb } from '../main/services/db';
import { getBattles, insertBattles, resolvePartialBattle } from '../main/services/repos/battles-repo';
import { scanReplayDirectory } from '../main/services/replay-scan';
import { getSessionReview } from '../main/services/session-review';
import { saveDossiers } from '../main/services/dossier';
import type { BattleRecord } from '../shared/types';

vi.mock('electron', () => ({ app: { getPath: () => ':memory:', isPackaged: false } }));
vi.mock('better-sqlite3', () => import('./sqlite'));
vi.mock('../main/services/wargaming', () => ({}));
// The synthetic snapshots below must never be mixed with a host WoT profile.
vi.mock('../main/services/wot-cache', () => ({ readLocalCache: () => ({ dossiers: [], reports: [] }) }));

const config = { accountId: 42, region: 'EU', replaysDir: '', username: 'Player', autoRefresh: false };
let root: string, file: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'hulldown-local-'));
  config.replaysDir = join(root, 'replays');
  mkdirSync(config.replaysDir);
  file = join(root, 'game.log');
});
afterEach(() => {
  closeDb();
  rmSync(root, { force: true, recursive: true });
});

const start = new Date(2026, 10, 17, 12).getTime();
const line = (time: string, body: string) => `[2026-11-17 ${time}.000] [INFO] [Main] [SCRIPT] ${body}\n`;
const login = line('11:58:00', "[Account] showGUI {'databaseID': 42, 'other': 'private'}");
const load = (time: string) => line(time, '[Avatar] log battle loading finished, arena period: 1');
const countdown = line('12:00:10', '[gui.battle_control.controllers.prebattle_highlights.sub_systems.pbh_sequence_handler] [PBH] Time left before current period ends: 20.000000 seconds');
const death = line('12:02:31', '[AvatarInputHandler.kill_cam_modes] [LookAtKillerMode] LookAtKillerMode is Enabled');
function update(time = '12:06:00', n = 1, damage = 1000, gross = 3000, net = -1500) {
  const values = `'battle_cnt': {'value': ${n}}, 'average_damage': {'diff': -37.5, 'value': (${damage}, ${n})}, ` +
    `'help_damage': {'value': (50.0, ${n})}, 'net_credits': {'value': ${net}}, 'income_credits': {'value': ${gross}}`;
  return line(time, `[gui.shared.personality] onClientUpdate: diff = {'sessionStats': {1: {'vehDayStat': {71: {${values}}}, 'dayStat': {'net_credits': {'value': 7777}}}}}`);
}

it('reads complete per-vehicle updates incrementally, handles rotation and never retains account payloads', async () => {
  expect((await readBattleLog(config)).games).toHaveLength(0);
  const beginning = login + load('12:00:00') + countdown + death;
  writeFileSync(file, beginning + update().slice(0, -4));
  const first = await readBattleLog(config);
  expect(first.games).toEqual([{ loadedAt: start, startedAt: start + 30000, destroyedAt: start + 151000 }]);
  expect(first.updates).toHaveLength(0);
  appendFileSync(file, update().slice(-4));
  const next = await readBattleLog(config);
  expect(next.updates).toEqual([{ at: start + 360000, tankId: 71, count: 1, damage: 1000, assist: 50, credits: 3000, netCredits: -1500 }]);
  expect(JSON.stringify(next)).not.toContain('private');
  expect((await readBattleLog(config)).changed).toBe(false);
  writeFileSync(file, login.replace('42', '99') + load('12:00:00') + update());
  expect(await readBattleLog(config)).toMatchObject({ games: [], updates: [] });
});

it('ignores a live-period clock, different accounts, malformed totals and text imitating log lines', async () => {
  writeFileSync(file, load('12:00:00') + login + load('12:00:00') + countdown.replace('20.0', '900.0') + death +
    update().replace('50.0, 1', '50.0, 2') + update().replace('3000', 'bad') +
    update().replace('vehDayStat', 'other') + 'chat: ' + update() +
    login.replace('42', '88') + load('12:09:00') + update());
  const log = await readBattleLog(config);
  expect(log.updates).toEqual([]);
  expect(log.games).toEqual([{ loadedAt: start }]);
});

function game(minute: number, patch: Partial<BattleRecord> = {}) {
  return {
    id: 0, accountId: 42, region: 'EU', arenaId: 'partial_' + minute, playedAt: start + minute * 60000,
    tankId: 71, tankKey: 'usa:test', tankName: 'Tank', mapName: 'Mines', battleType: 'Standard', bonusType: 1,
    result: 'loss' as const, source: 'wg' as const, damage: 1000, assist: 50, kills: 0, xp: 0, spotted: 0,
    shots: 0, hits: 0, pens: 0, damageReceived: 0, damageBlocked: 0, droppedCapture: 0, survived: false,
    lifeTime: 0, duration: 0, credits: 0, netCredits: 0, repairCost: 0, markOfMastery: 0,
    marksOnGun: 0, achievements: [], abandoned: true, statsEstimated: true, ...patch,
  };
}
const report = { source: 'replay' as const, abandoned: false, statsEstimated: false, lifeTime: 99,
  duration: 302, credits: 1200, netCredits: 300, arenaId: '901' };
const before = { tankId: 71, capturedAt: start - 5000, battles: 10, wins: 3, losses: 7, draws: 0,
  survivedBattles: 1, damageDealt: 8000, frags: 5, spotted: 5, droppedCapturePoints: 0, xp: 5000, assistedDamage: 100 };
const after = { ...before, capturedAt: start + 580000, battles: 11, losses: 8, damageDealt: 9000, assistedDamage: 150 };
const scan = () => scanReplayDirectory(config);
const review = () => getSessionReview(42, { period: 'all' }, new Date(start + 86400000), 'EU');

it.each(['damageDealt', 'xp', 'battles', 'survivedBattles'])('does not subtract a missing %s from a later dossier', async field => {
  insertBattles([game(0, { result: 'incomplete', source: undefined, statsEstimated: false })]);
  saveDossiers(42, [before, after], 'EU');
  getDb().prepare('UPDATE dossier_snapshots SET counters=json_set(counters, ?, NULL) WHERE captured_at=?')
    .run('$.' + field, before.capturedAt);
  await scan();
  expect(review().rows[0].result).toBe('incomplete');
});

it('keeps core counters while rejecting a partial combat baseline and clock', async () => {
  insertBattles([game(0, { result: 'incomplete', source: undefined, statsEstimated: false })]);
  const combat = { shots: 21, hits: 17, pens: 12, damageReceived: 4500, damageBlocked: 600 };
  saveDossiers(42, [
    { ...before, combat, timing: { lastBattleAt: start - 500000, totalLifeTime: 50 } },
    { ...after, combat, timing: { lastBattleAt: start + 300000, totalLifeTime: 170 } },
  ], 'EU');
  getDb().prepare(`UPDATE dossier_snapshots SET counters=json_set(counters, '$.combat.shots', NULL,
    '$.timing.totalLifeTime', NULL) WHERE captured_at=?`).run(before.capturedAt);
  await scan();
  const row = review().rows[0];
  expect(row).toMatchObject({ result: 'loss', damage: 1000, assist: 50 });
  expect(row.counterDetails).toEqual({ xp: 0 });
  expect(row.localDetails?.lifeTime).toBeUndefined();
});

it('keeps usable achievements, timing and signed credit pairs independently', () => {
  insertBattles([game(0), game(10)]);
  const update = getDb().prepare('UPDATE battles SET achievements=?, local_details=? WHERE arena_id=?');
  update.run('[null,17,{},0]', '{"lifeTime":80,"lifeSource":"log","credits":null,"netCredits":100}', 'partial_0');
  update.run('{"length":1}', '{"lifeTime":null,"lifeSource":"log","credits":0,"netCredits":-250}', 'partial_10');
  const [later, first] = getBattles(42);
  expect(first.achievements).toEqual([17, 0]);
  expect(first.localDetails).toEqual({ lifeTime: 80, lifeSource: 'log' });
  expect(later.achievements).toEqual([]);
  expect(later.localDetails).toEqual({ credits: 0, netCredits: -250 });
});

it('prefers a single tank delta, uses the last battle timestamp and keeps reports and scores isolated', async () => {
  insertBattles([game(0, { result: 'incomplete', source: undefined, statsEstimated: false })]);
  saveDossiers(42, [before, after], 'EU');
  writeFileSync(file, login + load('12:00:00') + countdown + death + update());
  await scan();
  expect(review().rows[0].localDetails).toEqual({ lifeTime: 120, lifeSource: 'log', credits: 3000, netCredits: -1500 });
  const timed = [
    { ...before, timing: { lastBattleAt: start - 900000, totalLifeTime: 2600 } },
    { ...after, timing: { lastBattleAt: start + 338000, totalLifeTime: 2719 } },
  ];
  expect(saveDossiers(42, timed, 'NA')).toBe(0);
  expect(saveDossiers(42, timed, 'EU')).toBe(2);
  expect(saveDossiers(42, timed, 'EU')).toBe(0);
  await scanReplayDirectory(config, true);
  const row = review().rows[0];
  expect(row.localDetails).toEqual({ lifeTime: 119, lifeSource: 'dossier', duration: 300, credits: 3000, netCredits: -1500 });
  expect(row).toMatchObject({ statsEstimated: true, lifeTime: 0, duration: 0, credits: 0, netCredits: 0 });
  expect(review().reports.battles).toBe(0);
  expect(review().earlyDeaths).toBe(0);
  expect((await scan()).countersChanged).toBe(false);
  expect(resolvePartialBattle(42, row.arenaId, game(0, { ...report, source: 'report' }))).toBe(true);
  await scanReplayDirectory(config, true);
  expect(review().rows).toMatchObject([{ id: row.id, duration: 302, lifeTime: 99, netCredits: 300 }]);
  expect(review().rows[0].localDetails).toBeUndefined();
  expect(review().reports.battles).toBe(1);
});

it('recovers late credits on a quiet scan, subtracts full results, handles signed or zero net and sorts alive', async () => {
  insertBattles([game(0), game(10, report), game(20)]);
  writeFileSync(file, login + load('12:00:00') + countdown + death + load('12:10:00'));
  await scan();
  expect(review().rows.at(-1)?.localDetails).toEqual({ lifeTime: 120, lifeSource: 'log' });
  appendFileSync(file, update('12:16:00', 2, 1000, 4200, 300) + load('12:20:00') + update('12:26:00', 3, 1000, 8200, -900));
  expect(await scan()).toMatchObject({ countersChanged: true, added: 0 });
  const rows = getSessionReview(42, { period: 'library', sort: 'lifeTime' }, new Date(start + 86400000), 'EU').rows;
  expect(rows.map(r => r.arenaId)).toEqual(['partial_0', '901', 'partial_20']);
  expect(rows[0].localDetails).toMatchObject({ credits: 3000, netCredits: 0 });
  expect(rows[1].localDetails).toBeUndefined();
  expect(rows[2].localDetails).toEqual({ credits: 4000, netCredits: -1200 });
  writeFileSync(file, '');
  await scanReplayDirectory(config, true);
  expect(review().rows[0].localDetails?.netCredits).toBe(-1200);
});

it('does not split ambiguous totals, cross accounts or modes, or use replay termination as match end', async () => {
  insertBattles([game(0), game(10), game(20, { bonusType: 27 }), game(0, { accountId: 99 }), { ...game(30), region: 'NA' }]);
  writeFileSync(file, login + load('12:00:00') + countdown + death + line('12:03:00', '[BattleReplay] BattleReplay.onReplayTerminated') +
    load('12:10:00') + update('12:16:00', 2) + load('12:20:00') + load('12:30:00'));
  await scan();
  expect(getBattles(42, 10, 0, 'EU').map(b => b.localDetails)).toEqual([undefined, undefined, { lifeTime: 120, lifeSource: 'log' }]);
  expect(getBattles(99)[0].localDetails).toBeUndefined();
  expect(getBattles(42, 10, 0, 'NA')[0].localDetails).toBeUndefined();
});

it('refuses mismatched damage, implausible credit differences and duplicate start markers', async () => {
  insertBattles([game(0), game(10, report)]);
  writeFileSync(file, login + load('12:00:00') + countdown + death + update('12:05:00', 1, 2000) +
    load('12:10:00') + update('12:16:00', 2, 1000, 300, 0));
  await scan();
  expect(review().rows[1].localDetails?.credits).toBeUndefined();
  writeFileSync(file, login + load('12:00:00') + load('12:00:01') + update());
  await scanReplayDirectory(config, true);
  expect(review().rows[1].localDetails?.credits).toBeUndefined();
});

it('bounds an older result by the first changed checkpoint after an unchanged garage return', async () => {
  insertBattles([game(0, { result: 'incomplete', source: undefined, statsEstimated: false })]);
  saveDossiers(42, [before, { ...before, capturedAt: start + 157000 }, after], 'EU');
  writeFileSync(file, login + load('12:00:00') + countdown + death);
  await scan();
  expect(review().rows[0].localDetails).toEqual({ lifeTime: 120, lifeSource: 'log', durationLimit: 551 });
  expect(review().rows[0].duration).toBe(0);
});

it('can read a paired vehicle clock without a game log and rejects a decrease in cumulative time', async () => {
  insertBattles([game(0, { result: 'incomplete', source: undefined, statsEstimated: false })]);
  saveDossiers(42, [
    { ...before, timing: { lastBattleAt: start - 500000, totalLifeTime: 1500 } },
    { ...after, timing: { lastBattleAt: start + 339000, totalLifeTime: 1300 } },
  ], 'EU');
  await scan();
  expect(review().rows[0].localDetails).toEqual({ duration: 300 });
});

it('resets the account context if WoT overwrites and regrows a log between polls', async () => {
  writeFileSync(file, login);
  await readBattleLog(config);
  writeFileSync(file, login.replace('42', '99') + load('12:00:00') + countdown + death);
  expect((await readBattleLog(config)).games).toEqual([]);
});

it('does not use data from other mode dictionaries or a chat message', async () => {
  const unrelated = update().replace('1: {', '1: {}, 27: {');
  writeFileSync(file, login + load('12:00:00') + countdown +
    death.replace('[LookAtKillerMode]', '[Chat] [LookAtKillerMode]') + unrelated);
  const seen = await readBattleLog(config);
  expect(seen.updates).toHaveLength(0);
  expect(seen.games[0].destroyedAt).toBeUndefined();
});

it('withdraws a derived credit amount when a corrected report contradicts the day counters', async () => {
  insertBattles([game(0), game(10, report)]);
  writeFileSync(file, login + load('12:00:00') + countdown + death + load('12:10:00') +
    update('12:16:00', 2, 1000, 4200, 300));
  await scan();
  expect(review().rows[1].localDetails?.credits).toBe(3000);
  insertBattles([game(10, { ...report, damage: 1500 })]);
  await scanReplayDirectory(config, true);
  expect(review().rows[1].localDetails).toEqual({ lifeTime: 120, lifeSource: 'log' });
});

it('keeps logged times on pending rows until a matching late report replaces the row', async () => {
  insertBattles([game(0, { result: 'incomplete', statsEstimated: false, source: undefined, tankId: undefined })]);
  writeFileSync(file, login + load('12:00:00') + countdown + death + update());
  await scan();
  const partial = review().rows[0];
  expect(partial.localDetails).toEqual({ lifeTime: 120, lifeSource: 'log' });
  expect(partial.result).toBe('incomplete');
  expect(resolvePartialBattle(42, partial.arenaId, game(0, report))).toBe(true);
  await scanReplayDirectory(config, true);
  const full = review().rows[0];
  expect(full.id).toBe(partial.id);
  expect(full.localDetails).toBeUndefined();
  expect(full.lifeTime).toBe(99);
});

it('skips oversized and fragmented log entries, then resumes at the next complete line', async () => {
  writeFileSync(file, login + 'x'.repeat(512 * 1024) + '\n' + 'x'.repeat(140000) + update() + load('12:00:00') + countdown + death);
  const log = await readBattleLog(config);
  expect(log.games[0].destroyedAt).toBe(start + 151000);
  expect(log.updates).toHaveLength(0);
});

it('waits for two starts on one vehicle and only counts their aggregate in the complete selection', async () => {
  const unknown = { result: 'incomplete' as const, source: undefined, statsEstimated: false, damage: 0, assist: 0 };
  insertBattles([game(0, unknown), game(4, { ...unknown, mapName: 'Lakeville' })]);
  saveDossiers(42, [before, after], 'EU');
  await scan();
  expect(review().combined.battles).toBe(0);
  expect(review().rows.every(b => b.result === 'incomplete')).toBe(true);
  saveDossiers(42, [{ ...after, capturedAt: start + 760000, battles: 12, wins: 4, damageDealt: 11300 }], 'EU');
  await scan();
  expect(review().combined).toMatchObject({ battles: 2, totalDamage: 3300 });
  for (const battle of review().rows) {
    expect(battle).toMatchObject({ result: 'incomplete', statsEstimated: false,
      counterGroup: { count: 2, included: true, source: 'dossier' } });
  }
  expect(review().reports.battles).toBe(0);
  const filtered = getSessionReview(42, { period: 'all', mapName: 'Lakeville' }, new Date(start + 86400000), 'EU');
  expect(filtered.combined.battles).toBe(0);
  expect(filtered.rows[0].counterGroup).toMatchObject({ count: 2, included: false });
});

it('uses a verified vehicle clock to keep a start made before the first local reading', async () => {
  insertBattles([game(0, { result: 'incomplete', statsEstimated: false, source: undefined })]);
  saveDossiers(42, [
    { ...before, capturedAt: start + 30000, timing: { lastBattleAt: start - 500000, totalLifeTime: 3000 } },
    { ...after, timing: { lastBattleAt: start + 410000, totalLifeTime: 3120 } },
  ], 'EU');
  await scan();
  expect(review().rows).toMatchObject([{ source: 'dossier', statsEstimated: true, damage: 1000 }]);
});
