import { afterEach, expect, it, vi } from 'vitest';
import { aggregateWnx, calculateWnx, getWnxColor } from '../shared/utils/wnx';
import { aggregateRatings } from '../shared/utils/wn8';
import { wnxForTank, refreshWnx, wnxUpdatedAt } from '../main/services/wnx-data';
import { closeDb, getDb } from '../main/services/db';
import { getProgressSnapshots } from '../main/services/repos/snapshots-repo';
import { getSessionReview, getSessions } from '../main/services/session-review';
import { getRecentBattlesByTank, getReplayMapStats } from '../main/services/battle-analytics';
import { getWn8Lab } from '../main/services/wn8-lab';
import { buildTank, computeOverallWn8AndWnx } from '../main/services/wg-data';
import { preparePlan, simulate } from '../shared/utils/wn8-lab';
import snapshot from '../main/data/wnx.json';

vi.mock('electron', () => ({ app: { getPath: () => ':memory:', isPackaged: false } }));
vi.mock('better-sqlite3', () => import('./sqlite'));
afterEach(() => {
  vi.unstubAllGlobals();
  closeDb();
});

// Read independently from the Tomato.gg interactive calculator, 2026-12-27 reference.
// Synthetic averages, including the three vehicles' own default (rounded) inputs.
it.each([
  [11057, 2234, 0.79, 0.46, 338, 1266],
  [11057, 2800, 1.3, 1, 650, 2110],
  [70209, 1901, 0.81, 0.98, 526, 1268],
  [70209, 4800, 3, 1, 700, 4987],
  [70209, 2100, 1, 2, 300, 1396],
  [19009, 946, 0.49, 3.17, 1297, 1264],
  [19009, 0, 0, 5, 1600, 297],
  [19009, 1200, 1, 7, 3200, 3601],
  [19009, 0, 0, 0, 0, 0],
])('matches the live calculator for tank %i, %i damage, %f frags, %f spots, %i assistance', (id, damage, kills, spotted, assist, score) => {
  expect(calculateWnx({ battles: 1, damage, kills, spotted, assist }, wnxForTank(id))).toBe(score);
});

it('keeps WNX coverage independent of XVM, and distinguishes missing or invalid values from zero', () => {
  const totals = { battles: 1, damage: 2100, kills: 1, spotted: 2, assist: 300, dropped: 10, wins: 1 };
  const expected = wnxForTank(70209)!;
  const wnxExpected = { ...expected, fallback: true };
  expect(aggregateRatings([{ totals, wnxExpected }, { totals }])).toEqual({
    wn8: null, rated: 0, wnx: 1396, wnxRated: 1, wnxFallback: 1,
  });
  expect(calculateWnx(totals)).toBeNull();
  expect(calculateWnx(totals, { ...expected, expFrag: 0 })).toBeNull();
  expect(calculateWnx({ ...totals, assist: NaN }, expected)).toBeNull();
  expect(calculateWnx({ ...totals, battles: 0 }, expected)).toBeNull();
  expect(getWnxColor(0)).toBe('#981f1f');
  expect(getWnxColor(1483)).toBe('#177844');
  expect(getWnxColor(5000)).toBe('#310740');
});

it('does not present a legacy progress snapshot as WNX', () => {
  getDb().exec('INSERT INTO progress_snapshots (account_id, taken_at, battles, wn8, wnx, win_rate) VALUES (1, 1, 10, 500, 999, 50)');
  expect(getProgressSnapshots(1)[0]).toMatchObject({ wn8: 500, wnx: null, wnxRatedBattles: null });
});

it('uses WG totals ahead of rounded averages for a vehicle and its career, skipping unavailable assistance', () => {
  const all = { battles: 10, damage_dealt: 21000, spotted: 20, frags: 10, wins: 3, survived_battles: 1,
    dropped_capture_points: 10, xp: 10000 };
  const tank = { tank_id: 70209, all: { ...all, radio_assisted_damage: 2345, track_assisted_damage: 655,
    avg_damage_assisted_radio: 235, avg_damage_assisted_track: 66 } };
  expect(buildTank(tank, undefined).wnx).toBe(1396);
  expect(computeOverallWn8AndWnx([tank, { tank_id: 11057, all }])).toMatchObject({ wnx: 1396, wnxRated: 10 });
  const arty = { tank_id: 8705, all: tank.all };
  expect(buildTank(arty, undefined).wnx).toBeNull();
  const withStun = { ...arty, all: { ...arty.all, stun_assisted_damage: 5250 } };
  expect(buildTank(withStun, undefined).wnx).toBe(calculateWnx({
    battles: 10, damage: 21000, kills: 10, spotted: 20, assist: 8250,
  }, wnxForTank(8705)));
});

it('stores public data once, rejects truncated updates and retains offline coverage', async () => {
  const raw = { meta: { status: 'good', updated: snapshot.updated },
    data: snapshot.rows.map(([tank_id, expected_damage, expected_frags, expected_spots, expected_assistance, flag]) =>
      ({ tank_id, expected_damage, expected_frags, expected_spots, expected_assistance, is_fallback: !!flag })) };
  const request = vi.fn(async () => Response.json(raw));
  vi.stubGlobal('fetch', request);
  await Promise.all([refreshWnx(true), refreshWnx(true)]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(wnxUpdatedAt()).toBe(Date.parse(snapshot.updated));
  const read = () => getDb().prepare('SELECT data FROM expected_values WHERE id=2').get();
  const saved = read();
  expect(saved).toBeDefined();
  raw.data.length = 5;
  await refreshWnx(true);
  expect(read()).toEqual(saved);
  expect(wnxForTank(70209)?.expDmg).toBeCloseTo(1900.549289);
});

it('uses only artillery reports with measured stun and adds it to assistance once in every view', () => {
  const put = getDb().prepare(`INSERT INTO battles
    (account_id, arena_id, played_at, bonus_type, tank_id, tank_key, tank_name, map_name,
      battle_type, result, source, damage, kills, spotted, assist, stun_assist)
    VALUES (1, ?, ?, 1, 8705, 'spg', 'Artillery', 'Test', 'Standard', 'loss', ?, 1200, 1, 0, 120, ?)`);
  const now = new Date();
  put.run('1', now.getTime() - 3, 'replay', 800);
  put.run('2', now.getTime() - 2, 'report', null);
  const wnx = calculateWnx({ battles: 1, damage: 1200, kills: 1, spotted: 0, assist: 920 }, wnxForTank(8705));
  expect(wnx).toBeGreaterThan(0);
  const review = getSessionReview(1, { period: 'last', sort: 'wnx' }, now);
  expect(review.reports).toMatchObject({ battles: 2, wnx, wnxRated: 1 });
  expect(review.rows.map(r => r.wnx)).toEqual([wnx, undefined]);
  expect(getReplayMapStats(1, 0)).toMatchObject([{ wnx, wnxRated: 1 }]);
  const plan = preparePlan(getWn8Lab(1, 'last', now).tanks, 'spg', true, 0, 'WNX')!;
  expect(plan.defaults.assist).toBe(920);
  expect(plan.current).toBe(wnx);
  put.run('3', now.getTime() - 1, 'replay', 0);
  expect(getSessionReview(1, { period: 'last' }, now).reports.wnxRated).toBe(2);
  put.run('4', now.getTime(), 'wg', null);
  expect(getSessions(1, 1, now.getTime())[0]).toMatchObject({
    battles: 4, reports: 3, wnxRated: 2, wnxEstimated: false,
  });
  expect(getRecentBattlesByTank(1, 1000)[0]).toMatchObject({ battles: 4, estimated: 1 });
});

it('weights mixed sessions once, matches the map filter and simulates assistance without XVM', () => {
  const put = getDb().prepare(`INSERT INTO battles
    (account_id, arena_id, played_at, bonus_type, tank_id, tank_key, tank_name, map_name,
      battle_type, result, stats_estimated, source, damage, kills, spotted, assist)
    VALUES (1, ?, ?, 1, ?, ?, 'Tank', 'Future map', 'Standard', 'loss', ?, ?, ?, ?, ?, ?)`);
  const now = new Date();
  const games = [
    [70209, 1600, 0, 1, 100, 1], [11057, 600, 0, 0, 0, 1], [70209, 1300, 0, 1, 0, 1],
    [70209, 4800, 3, 1, 700, 0], [19009, 0, 0, 4, 1500, 1], [70209, 442, 0, 0, 144, 1],
    [70209, 2100, 1, 2, 300, 0], [11057, 1000, 0, 0, 0, 1], [70209, 3184, 1, 0, 34, 0],
  ];
  games.forEach(([id, damage, kills, spotted, assist, estimate], i) => {
    put.run(String(i), now.getTime() - i - 1, id, String(id), estimate, estimate ? 'wg' : 'replay', damage, kills, spotted, assist);
  });
  const result = getSessionReview(1, { period: 'last', sort: 'wnx', limit: 1 }, now);
  expect(result.rows[0].wnx).toBe(4987);
  expect(result.combined).toMatchObject({ wnx: 859, wnxRated: 9, wn8: null });
  expect(result.reports).toMatchObject({ wnx: 2792, wnxRated: 3 });
  expect(getSessions(1, 1, now.getTime())[0]).toMatchObject({
    battles: 9, reports: 3, wnx: 859, wnxRated: 9, wnxEstimated: true,
  });
  expect(getReplayMapStats(1, 0)).toMatchObject([{ mapName: 'Future map', wnx: 2792, wnxRated: 3 }]);
  const { tanks } = getWn8Lab(1, 'last', now);
  const plan = preparePlan(tanks, '70209', true, 0, 'WNX')!;
  expect(plan.current).toBe(2792);
  expect(plan.score(plan.defaults)).toBe(plan.current);
  expect(plan.score({ ...plan.defaults, wins: 3, dropped: 30 })).toBe(plan.current);
  expect(plan.score({ ...plan.defaults, assist: plan.defaults.assist + 300 })).toBeGreaterThan(plan.current);
  const next = preparePlan(tanks, '70209', false, 5, 'WNX')!;
  const test = simulate(next, next.defaults, 3000)!;
  expect(test.changes.map(c => c.key)).toEqual(['damage', 'assist', 'kills', 'spotted']);
  expect(next.score({ ...next.defaults, damage: test.minimum!.damage })).toBeGreaterThanOrEqual(3000);
  expect(next.score({ ...next.defaults, damage: test.minimum!.damage - 1 })).toBeLessThan(3000);
  expect(next.preview(next.defaults).sums.battles).toBe(8);
  expect(aggregateWnx(tanks).wnx).toBe(plan.current);
});
