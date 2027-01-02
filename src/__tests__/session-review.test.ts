import { creditHistory, recordBalance } from '../main/services/credit-history';
import { creditGoals, creditOverview } from '../main/services/credit-goals';
import { garageRows, hourlyEarners } from '../renderer/utils/wallet';
import { insights, rankVehicles } from '../renderer/components/economy/metrics';
import { saveSnapshot, saveSnapshotIfDistinct } from '../main/services/repos/tank-snapshots-repo';
import { buildReplayBuffer } from './replay-fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BattleRecord, SessionReview } from '../shared/types';
import { DAY, MINUTE } from '../shared/utils/time';
import { sessionQuerySchema } from '../main/ipc/validators';
import { getSessionReview, getSessions } from '../main/services/session-review';
import { getEconomy } from '../main/services/economy';
import { getSessionReport } from '../main/services/session-report';
import { getWn8Lab } from '../main/services/wn8-lab';
import { scanReplayDirectory } from '../main/services/replay-scan';
import { recoverSingleBattles, restoreCombatBaselines, saveDossiers } from '../main/services/dossier';
import {
  getRecentBattlesByTank, getReplayMapStats, getReplayTankContext, getReplayTankStats,
} from '../main/services/battle-analytics';
import {
  cleanupPartialBattles, getBattleByArenaId, getEvidence, getPreviousReports, insertBattles, resolvePartialBattle,
} from '../main/services/repos/battles-repo';
import { clearBattles, getStats, getTankDetails, saveExpectedValues, savePlayerInfo, saveTankDetails, saveWgDataCache } from '../main/services/cache';
import { closeDb, getDb } from '../main/services/db';
import { registerHandlers } from '../main/ipc/handlers';
import { clearMemCache, getMemWgData, getWn8Exp, resolveTankId, restoreVehicleLookups } from '../main/services/wg-data';

// Run the real schema migrations and SQL without loading Electron's native bindings.
const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { getPath: () => ':memory:', isPackaged: false },
  ipcMain: { handle: handlers.set.bind(handlers) },
}));
vi.mock('../main/services/config', () => ({ getConfig: () => ({ accountId: 1, region: 'EU' }) }));
vi.mock('better-sqlite3', async () => {
  const { default: MemoryDatabase } = await import('./sqlite');
  class LegacyDatabase extends MemoryDatabase {
    constructor() {
      super();
      this.exec(`
        CREATE TABLE tank_details (tank_id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
        INSERT INTO tank_details VALUES (71, '{"accountId":1,"region":"EU","details":{"recommendations":"persisted"}}', 123);
        INSERT INTO tank_details VALUES (72, 'broken', 123);
      `);
    }
  }
  return { default: LegacyDatabase };
});

const expected = { tankId: 71, expDmg: 1000, expFrag: 1, expSpot: 1, expDef: .5, expWinRate: .5 };
const emptyStats = { battles: 0, wins: 0, damage_dealt: 0, frags: 0, survived_battles: 0, spotted: 0, xp: 0, dropped_capture_points: 0 };
// No network methods should be needed to enrich a local session.
vi.mock('../main/services/wargaming', () => ({}));
vi.mock('../main/services/wot-cache', () => ({
  readLocalCache: () => ({ reports: [], dossiers: [] }),
  matchReport: () => undefined,
}));
beforeEach(async () => {
  clearMemCache();
  saveExpectedValues(new Map([
    [71, expected], [70209, { ...expected, tankId: 70209 }], [73, { ...expected, tankId: 73, expDmg: 2200, expSpot: .8, expWinRate: .52 }],
  ]), Date.now());
  await getWn8Exp();
});

const now = new Date(2026, 2, 29, 21, 0);
const midnight = new Date(2026, 2, 29).getTime();
let next = 0;
function battle(playedAt: number, patch: Partial<BattleRecord> = {}): BattleRecord {
  return {
    id: 0, accountId: 1, arenaId: String(++next), playedAt, tankId: 71,
    tankKey: 'key', tankName: 'Tank', bonusType: 1, battleType: 'Standard', mapName: 'Mines',
    result: 'win', damage: 2000, kills: 1, assist: 500, duration: 300, lifeTime: 60,
    shots: 4, hits: 3, pens: 2, spotted: 1, xp: 1000, credits: 5000, survived: false,
    droppedCapture: 0, damageReceived: 0, damageBlocked: 0, repairCost: 200, netCredits: 4500,
    markOfMastery: 0, marksOnGun: 0, achievements: [], abandoned: false, statsEstimated: false,
    ...patch,
  };
}

afterEach(() => {
  closeDb();
  vi.useRealTimers();
});

describe('session bounds and coverage', () => {
  it('marks WN8 only when estimates contribute to the rated sample', () => {
    insertBattles([battle(midnight), battle(midnight + MINUTE, { statsEstimated: true, source: 'dossier' }),
      battle(midnight + 2 * MINUTE, { tankId: 999999, tankKey: 'unknown', statsEstimated: true, source: 'dossier' })]);
    expect(getSessionReview(1, { period: 'last' }, now).wn8Estimated).toBe(true);
    expect(getSessions(1, 1, now.getTime())[0].wn8Estimated).toBe(true);
    expect(getSessionReview(1, { period: 'last', tankKey: 'unknown' }, now).wn8Estimated).toBe(false);
  });

  it('corrects old Frontline rows in place and keeps them out of single-vehicle and Random samples', () => {
    const legacy = battle(midnight, { bonusType: 27, battleType: 'Grand Battle', source: 'replay' });
    const combined = { ...legacy, tankId: undefined, tankName: 'Multiple vehicles', battleType: 'Frontline',
      vehicleCount: 3, damage: 8200 };
    insertBattles([legacy, battle(midnight + MINUTE)]);
    const id = getBattleByArenaId(1, legacy.arenaId)?.id;
    expect(insertBattles([combined])).toBe(1);
    expect(insertBattles([combined])).toBe(0);
    const library = getSessionReview(1, { period: 'library' }, now);
    expect(library.total).toBe(2);
    const row = library.rows.find(item => item.id === id)!;
    expect(row).toMatchObject({ damage: 8200, battleType: 'Frontline', vehicleCount: 3, tankName: 'Multiple vehicles' });
    expect(row.tankId).toBeUndefined();
    expect(row.wn8).toBeUndefined();
    expect(getSessionReview(1, { period: 'library', tankKey: row.tankKey }, now).total).toBe(1);
    expect(getSessionReview(1, { period: 'library', tankKey: 'key' }, now).total).toBe(1);
    expect(getSessionReview(1, { period: 'all' }, now).reports.totalDamage).toBe(2000);
  });

  it('counts only new pending identities through a full scan, correction and rescan', async () => {
    const replaysDir = mkdtempSync(join(tmpdir(), 'hulldown-scan-'));
    const cfg = { replaysDir, accountId: 1, username: 'Player', region: 'EU', autoRefresh: false };
    const write = (filename: string, minute: number, xp?: unknown) => {
      const setup = { playerID: 1, playerName: 'Player', serverName: 'EU1', playerVehicle: 'test',
        dateTime: `29.03.2026 10:0${minute}:00`, battleType: 1, gameplayID: 'ctf', mapDisplayName: 'Mines' };
      const stats = { accountDBID: 1, team: 1, health: 1, damageDealt: 100, damageAssistedRadio: 0,
        damageAssistedTrack: 0, kills: 0, shots: 1, directEnemyHits: 1, piercings: 1, spotted: 0,
        droppedCapturePoints: 0, xp, typeCompDescr: 71 };
      const result = xp === undefined ? undefined : { arenaUniqueID: minute, personal: { 71: stats }, common: { winnerTeam: 1 } };
      writeFileSync(join(replaysDir, filename + '.wotreplay'), buildReplayBuffer(setup, result));
    };
    try {
      write('a', 1);
      write('b', 1);
      write('c', 2, [5, 7]);
      write('d', 3, 300);
      expect(await scanReplayDirectory({ ...cfg, region: 'NA' }, true)).toMatchObject({ added: 0 });
      expect(await scanReplayDirectory(cfg, true)).toMatchObject({
        added: 2, pending: 1, errors: 1, errorFiles: ['c.wotreplay'],
      });
      write('c', 2, 150);
      expect(await scanReplayDirectory(cfg, true)).toMatchObject({ added: 1, pending: 0, errors: 0 });
      write('b', 1, 200);
      expect(await scanReplayDirectory(cfg, true)).toMatchObject({ added: 0, pending: 0, backfilled: 1 });
      expect(await scanReplayDirectory(cfg, true)).toMatchObject({ added: 0, pending: 0, backfilled: 0 });
      expect(getSessionReview(1, { period: 'last' }, now)).toMatchObject({ total: 3, reports: { battles: 3 } });
    } finally {
      rmSync(replaysDir, { recursive: true, force: true });
    }
  });

  it('uses the same region across Session, Lab, Tanks, Trends and coaching evidence', async () => {
    registerHandlers(() => true);
    const eu = { ...battle(Date.now() - 3 * MINUTE, { arenaId: 'eu', damage: 1700 }), region: 'EU' };
    const na = { ...battle(Date.now() - MINUTE, { arenaId: 'na', damage: 9100 }), region: 'NA' };
    insertBattles([eu, na]);
    const call = (key: string, ...args: unknown[]) => handlers.get(key)!(null, ...args);
    expect(await call('session:review', { period: 'last' })).toMatchObject({
      total: 1, combined: { totalDamage: 1700 }, rows: [{ arenaId: 'eu' }],
    });
    expect(await call('coach:wn8-lab', 'last')).toMatchObject({ tanks: [{ totals: { battles: 1, damage: 1700 } }] });
    expect(await call('replays:tank-stats', 0)).toMatchObject([{ battles: 1, avgDamage: 1700 }]);
    expect(await call('replays:sessions', 1)).toMatchObject([{ battles: 1, avgDamage: 1700 }]);
    expect(await call('replays:economy', { period: 'all' })).toMatchObject({ totals: { battles: 1, damage: 1700 } });
    await expect(call('replays:economy', { period: 'all', accountId: 2 })).rejects.toThrow();
    await expect(call('replays:economy', { period: 'library' })).rejects.toThrow();
    await expect(call('replays:economy', { period: 'all', tankId: -1 })).rejects.toThrow();
    await expect(call('replays:economy', { period: 'all', tankId: 71, tankKey: 'key' })).rejects.toThrow();
    expect(await call('replays:count')).toBe(1);
    expect(await call('coach:evidence', 'na')).toEqual([]);
    expect(await call('coach:evidence', [getBattleByArenaId(1, 'na')!.id])).toEqual([]);
    expect(getSessionReview(1, { period: 'last' }, new Date(), 'NA').combined.totalDamage).toBe(9100);
    expect(getReplayMapStats(1, 0, '')).toEqual([]);
    expect(getSessionReview(1, { period: 'all' }, new Date(), '').total).toBe(0);
  });

  it('withholds ambiguous ratings consistently without losing full reports or their individual scores', () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    insertBattles([battle(midnight), battle(midnight + MINUTE, { tankId: 73 })]);
    saveWgDataCache(1, [], { 71: { tank_id: 71, tag: 'key', name: 'Tank' } });
    restoreVehicleLookups(1);
    const review = getSessionReview(1, { period: 'last' }, now);
    expect(review.reports).toMatchObject({ battles: 2, rated: 0, wn8: null, wnx: null });
    expect(review.combined).toMatchObject({ rated: 0, wn8: null, wnx: null });
    expect(review.rows.every(b => b.wn8 != null)).toBe(true);
    expect(getSessionReport(1, 1, undefined, now)?.reports.rated).toBe(0);
    expect(getSessions(1)[0].rated).toBe(0);
    expect(getWn8Lab(1, 'last', now).tanks[0].expected).toBeUndefined();
    expect(getRecentBattlesByTank(1, 1000)[0].ambiguous).toBeTruthy();
    expect(getReplayTankStats(1, DAY, () => expected, () => 71)[0]).toMatchObject({
      tankId: undefined, hasExpectedValues: false, reports: 2, wn8: null, wnx: null,
    });
  });

  it('merges previously imported partial copies without deleting another map or player', () => {
    const pending = battle(midnight, { arenaId: 'partial_original', result: 'incomplete', tankId: undefined });
    insertBattles([pending, { ...pending, arenaId: 'partial_lake', mapName: 'Lake' }, { ...pending, accountId: 2 }]);
    // Simulate the duplicate rows left by a release before deduplication.
    getDb().prepare(`
      INSERT INTO battles (account_id, arena_id, played_at, tank_key, map_name, battle_type, result, bonus_type)
      VALUES (1, 'partial_copy', ?, 'key', 'Mines', 'Standard', 'incomplete', 1)
    `).run(midnight);
    expect(cleanupPartialBattles(1)).toBe(1);
    insertBattles([battle(midnight, { arenaId: '123' })]);
    expect(cleanupPartialBattles(1)).toBe(1);
    expect(getBattleByArenaId(1, 'partial_lake')?.result).toBe('incomplete');
    expect(getBattleByArenaId(2, 'partial_original')?.result).toBe('incomplete');
    expect(getSessionReview(1, { period: 'last' }, now)).toMatchObject({ total: 2, reports: { battles: 1 } });
    insertBattles([{ ...pending, arenaId: 'partial_lake', mapName: 'Lake', bonusType: 2 }]);
    expect(getSessionReview(1, { period: 'last' }, now).total).toBe(1);
    expect(getBattleByArenaId(1, 'partial_lake')?.bonusType).toBe(2);
  });

  it('never replaces a pending EU battle with a colliding NA result', () => {
    const pending = { ...battle(midnight, { arenaId: 'partial_eu', result: 'incomplete' }), region: 'EU' };
    const other = { ...battle(midnight, { arenaId: '123', source: 'replay' }), region: 'NA' };
    insertBattles([pending, other]);
    const original = getBattleByArenaId(1, pending.arenaId, 'EU');
    const foreign = getBattleByArenaId(1, other.arenaId, 'NA');
    expect(resolvePartialBattle(1, pending.arenaId, { ...other, region: 'EU' })).toBe(false);
    expect(resolvePartialBattle(1, pending.arenaId, { ...other, arenaId: '456' })).toBe(false);
    expect(getBattleByArenaId(1, pending.arenaId, 'EU')).toEqual(original);
    expect(getBattleByArenaId(1, other.arenaId, 'NA')).toEqual(foreign);
    expect(getBattleByArenaId(1, '456')).toBeNull();
  });

  it('uses a rounded legacy arena ID only in a compatible region', () => {
    const exact = { ...battle(midnight, { arenaId: '1234567890123456789', source: 'replay' }), region: 'EU' };
    const rounded = { ...exact, arenaId: '1234567890123456800', damage: 100, region: 'NA' };
    insertBattles([rounded]);
    expect(insertBattles([exact])).toBe(1);
    expect(insertBattles([exact])).toBe(0);
    expect(getBattleByArenaId(1, rounded.arenaId, 'NA')?.damage).toBe(100);
    expect(getBattleByArenaId(1, exact.arenaId, 'EU')?.damage).toBe(2000);
  });

  it('uses a matching WG group once, never assigning its stats to individual battles or a partial selection', () => {
    const report = battle(midnight, { source: 'replay' });
    const first = battle(midnight + MINUTE, { result: 'incomplete', arenaId: 'partial_early' });
    const last = battle(midnight + 80 * MINUTE, { result: 'incomplete', arenaId: 'partial_late', mapName: 'Lake' });
    insertBattles([report, first, last]);
    const snapshot = {
      capturedAt: midnight + 100 * MINUTE, battles: 3, wins: 2, losses: 1, draws: 0,
      damageDealt: 5300, survivedBattles: 1, frags: 3, spotted: 4, droppedCapturePoints: 2, xp: 900, assistedDamage: 709,
    };
    const review = () => getSessionReview(1, { period: 1 }, now, 'EU');
    saveSnapshot(1, 71, snapshot, 'NA');
    saveSnapshot(2, 71, snapshot, 'EU');
    expect(review().combined.battles).toBe(1);
    saveSnapshot(1, 71, { ...snapshot, damageDealt: 1 }, 'EU');
    expect(review().combined.battles).toBe(1);
    saveSnapshotIfDistinct(1, 71, { ...snapshot, capturedAt: snapshot.capturedAt + 1 }, 'EU');
    const all = review();
    expect(all.combined).toMatchObject({ battles: 3, totalDamage: 5300, wins: 2 });
    expect(all.reports.battles).toBe(1);
    expect(all.rows[0]).toMatchObject({ result: 'incomplete', counterGroup: {
      source: 'wg', count: 2, included: true, damage: 3300, wins: 1, losses: 1,
    } });
    expect(getSessionReport(1, 1, undefined, now, 'EU')?.combined.totalDamage).toBe(5300);
    const recent = getSessionReview(1, { period: 'last' }, now, 'EU');
    expect(recent.combined.battles).toBe(0);
    expect(recent.rows[0].counterGroup).toMatchObject({ included: false, count: 2 });
    const library = getSessionReview(1, { period: 'library' }, now, 'EU');
    expect(library.rows[0].counterGroup).toMatchObject({ source: 'wg', included: false, count: 2 });
    expect(library.combined.battles).toBe(0);
    expect(library.rows[0].wn8).toBeUndefined();
    expect(getSessionReview(1, { period: 1, mapName: 'Mines' }, now, 'EU').combined.battles).toBe(1);
    expect(getSessions(1, 2, now.getTime(), 'EU').map(s => s.battles)).toEqual([0, 1]);
    saveDossiers(1, [{ ...snapshot, tankId: 71 }], 'EU');
    expect(review().combined.totalDamage).toBe(5300);
    expect(review().rows[0].counterGroup?.source).toBe('dossier');
    insertBattles([{ ...last, arenaId: '777', result: 'loss', source: 'report' }]);
    expect(review().rows[0].counterGroup).toBeUndefined();
  });

  it('keeps counter differences separate across cached history windows and fresh requests', () => {
    const waiting = (minute: number) => battle(midnight + minute * MINUTE, { result: 'incomplete' });
    insertBattles([waiting(1), waiting(2), waiting(80), waiting(81)]);
    const first = {
      capturedAt: midnight + 20 * MINUTE, tankId: 71, battles: 2, wins: 1, losses: 1, draws: 0,
      damageDealt: 2300, survivedBattles: 1, frags: 3, spotted: 4, droppedCapturePoints: 2, xp: 1400, assistedDamage: 709,
    };
    saveDossiers(1, [first]);
    const history = () => getSessions(1, 2, now.getTime()).map(s => [s.total, s.battles, s.reports, s.totalDamage]);
    expect(history()).toEqual([[2, 0, 0, 0], [2, 2, 0, 2300]]);
    saveDossiers(1, [{ ...first, capturedAt: midnight + 100 * MINUTE, battles: 4, wins: 3, damageDealt: 5300 }]);
    expect(history()).toEqual([[2, 2, 0, 3000], [2, 2, 0, 2300]]);
  });

  it('repairs a WG estimate from a later isolated local delta without inventing combat fields', () => {
    const old = battle(midnight, {
      arenaId: 'partial_map', result: 'loss', damage: 0, assist: 219, xp: 372,
      statsEstimated: true, source: 'wg', abandoned: true,
    });
    insertBattles([old]);
    const before = { tankId: 71, capturedAt: midnight - 9000, battles: 26, wins: 15, losses: 10, draws: 1,
      survivedBattles: 9, damageDealt: 52819, frags: 22, spotted: 19, droppedCapturePoints: 0, xp: 21689, assistedDamage: 10252 };
    saveDossiers(1, [before], 'EU');
    expect(recoverSingleBattles(1, 'EU')).toBe(0);
    expect(getBattleByArenaId(1, old.arenaId)?.source).toBe('wg');
    const after = { ...before, capturedAt: midnight + 8 * MINUTE, battles: 27, losses: 11,
      damageDealt: 54180, xp: 22118 };
    saveDossiers(1, [after], 'EU');
    expect(recoverSingleBattles(1, 'EU')).toBe(1);
    const review = () => getSessionReview(1, { period: 'last' }, now, 'EU');
    const fixed = review();
    expect(fixed.reports.battles).toBe(0);
    expect(fixed.combined.totalDamage).toBe(1361);
    expect(fixed.rows[0]).toMatchObject({ source: 'dossier', result: 'loss', damage: 1361, assist: 0, statsEstimated: true });
    expect(fixed.rows[0].counterDetails).toEqual({ xp: 429 });
    expect(recoverSingleBattles(1, 'EU')).toBe(0);
  });

  it('isolates a recent WG result despite older gaps, then shows additional local counters in both views', () => {
    const missing = { result: 'incomplete' as const, abandoned: true, damage: 0, assist: 0 };
    insertBattles([battle(midnight - 90 * MINUTE, missing), battle(midnight, missing)]);
    const before = { tankId: 71, capturedAt: midnight - 8_000, battles: 51, wins: 29, losses: 21, draws: 1,
      survivedBattles: 13, damageDealt: 102552, frags: 32, spotted: 55, droppedCapturePoints: 0, xp: 45904, assistedDamage: 18079 };
    const after = { ...before, capturedAt: midnight + 8 * MINUTE, battles: 52, losses: 22, damageDealt: 103568, spotted: 56, xp: 46210 };
    saveSnapshot(1, 71, { ...before, capturedAt: midnight - 20 * MINUTE }, 'EU');
    saveSnapshot(1, 71, after, 'EU');
    expect(recoverSingleBattles(1, 'EU')).toBe(0);
    saveDossiers(1, [{ ...before, capturedAt: midnight - 10_000, frags: 31 }], 'EU');
    expect(recoverSingleBattles(1, 'EU')).toBe(0);
    saveDossiers(1, [before], 'EU');
    expect(recoverSingleBattles(1, 'EU')).toBe(1);
    const review = () => getSessionReview(1, { period: 'last' }, now, 'EU');
    expect(review().rows[0]).toMatchObject({ source: 'wg', damage: 1016, assist: 0, spotted: 1, xp: 306 });
    const combat = { shots: 396, hits: 313, pens: 206, damageReceived: 124005, damageBlocked: 110275 };
    const enriched = [{ ...before, combat }, { ...after, combat: {
      shots: 399, hits: 315, pens: 208, damageReceived: 126765, damageBlocked: 110895,
    } }];
    expect(saveDossiers(1, enriched, 'EU')).toBe(2);
    expect(saveDossiers(1, enriched, 'EU')).toBe(0);
    expect(recoverSingleBattles(1, 'EU')).toBe(1);
    const expected = { xp: 306, combat: { shots: 3, hits: 2, pens: 2, damageReceived: 2760, damageBlocked: 620 } };
    const current = review();
    const all = getSessionReview(1, { period: 'library' }, now, 'EU');
    for (const b of [current.rows[0], current.chart[0], all.rows[0]]) {
      expect(b.source).toBe('dossier');
      expect(b.counterDetails).toEqual(expected);
    }
    expect(all.rows[1].result).toBe('incomplete');
    expect(current.reports.battles).toBe(0);
  });

  it('accepts raw WG combat totals only for an identical local checkpoint and prefers full local counters', () => {
    const before = { tankId: 71, capturedAt: midnight - MINUTE, battles: 27, wins: 15, losses: 11, draws: 1,
      survivedBattles: 9, damageDealt: 54180, frags: 22, spotted: 19, droppedCapturePoints: 0, xp: 22118, assistedDamage: 10252 };
    const after = { ...before, capturedAt: midnight + 8 * MINUTE, battles: 28, losses: 12, damageDealt: 58268,
      frags: 23, spotted: 20, xp: 23095, assistedDamage: 11826,
      combat: { shots: 230, hits: 173, pens: 128, damageReceived: 41306, damageBlocked: 3570 } };
    insertBattles([battle(midnight, { result: 'incomplete', abandoned: true })]);
    saveDossiers(1, [before, { ...before, capturedAt: midnight + 3 * MINUTE }, after], 'EU');
    const stat = { account_id: 1, tank_id: 71, all: {
      battles: 27, wins: 15, losses: 11, draws: 1, survived_battles: 9, damage_dealt: 54180, frags: 22,
      spotted: 19, dropped_capture_points: 0, xp: 22118, radio_assisted_damage: 10005, track_assisted_damage: 247,
      shots: 218, hits: 162, piercings: 119, damage_received: 39606, avg_damage_blocked: 132.22,
    } };
    const saved = { updatedAt: midnight - 5000, tankStats: [stat] };
    expect(restoreCombatBaselines(1, 'NA', saved)).toBe(0);
    for (const invalid of [{ ...stat, account_id: 2 }, { ...stat, all: { ...stat.all, frags: 23 } },
      { ...stat, all: { ...stat.all, hits: undefined } }]) {
      expect(restoreCombatBaselines(1, 'EU', { ...saved, tankStats: [invalid] })).toBe(0);
    }
    expect(restoreCombatBaselines(1, 'EU', saved)).toBe(1);
    expect(restoreCombatBaselines(1, 'EU', saved)).toBe(0);
    expect(recoverSingleBattles(1, 'EU')).toBe(1);
    const combat = () => getSessionReview(1, { period: 'last' }, now, 'EU').rows[0].counterDetails?.combat;
    expect(combat()).toEqual({ shots: 12, hits: 11, pens: 9, damageReceived: 1700, wgBaseline: true });
    expect(saveDossiers(1, [{ ...before, combat: {
      shots: 218, hits: 162, pens: 119, damageReceived: 39606, damageBlocked: 3570,
    } }], 'EU')).toBe(1);
    expect(combat()).toEqual({ shots: 12, hits: 11, pens: 9, damageReceived: 1700, damageBlocked: 0 });
  });

  it('recomputes a dependent dossier estimate after corrections and withdraws a contradictory estimate', () => {
    const report = battle(midnight, { source: 'replay', damage: 1234 });
    const pending = battle(midnight + MINUTE, {
      arenaId: 'partial_dossier', tankId: undefined, result: 'incomplete', damage: 0,
    });
    insertBattles([report, pending]);
    saveDossiers(1, [{
      capturedAt: midnight + 20 * MINUTE, tankId: 71, battles: 2, wins: 1, losses: 1, draws: 0,
      damageDealt: 3234, survivedBattles: 1, frags: 3, spotted: 4, droppedCapturePoints: 2, xp: 1400, assistedDamage: 709,
    }]);
    const estimate = () => getBattleByArenaId(1, pending.arenaId);
    const totals = () => getSessionReview(1, { period: 'last' }, now).combined;
    expect(recoverSingleBattles(1)).toBe(1);
    expect(estimate()).toMatchObject({ damage: 2000, result: 'loss', source: 'dossier' });
    insertBattles([{ ...report, damage: 2234 }]);
    expect(recoverSingleBattles(1)).toBe(1);
    expect(estimate()).toMatchObject({ damage: 1000, result: 'loss', source: 'dossier' });
    expect(totals()).toMatchObject({ totalDamage: 3234, avgDamage: 1617, battles: 2 });
    expect(recoverSingleBattles(1)).toBe(0);
    insertBattles([{ ...report, damage: 4000 }]);
    expect(recoverSingleBattles(1)).toBe(1);
    expect(estimate()).toMatchObject({ result: 'incomplete', damage: 0, statsEstimated: false, source: null });
    expect(totals()).toMatchObject({ totalDamage: 4000, battles: 1 });
    insertBattles([report]);
    expect(recoverSingleBattles(1)).toBe(1);
    expect(totals()).toMatchObject({ totalDamage: 3234, battles: 2 });
  });

  it('filters verified early destructions before pagination without changing the session or chart', () => {
    insertBattles([
      battle(midnight, { lifeTime: 119 }), battle(midnight + 1, { lifeTime: 120 }),
      battle(midnight + 2, { lifeTime: 0 }), battle(midnight + 3, { lifeTime: 90, survived: true }),
      battle(midnight + 4, { lifeTime: 11, duration: 10 }), battle(midnight + 5, { lifeTime: 40 }),
      battle(midnight + 6, { source: 'wg', statsEstimated: true }), battle(midnight + 7, { result: 'incomplete' }),
      battle(midnight + 8, { accountId: 2 }),
    ]);
    const review = getSessionReview(1, { period: 'last' }, now);
    const query = sessionQuerySchema.parse({ period: 'last', earlyOnly: true, limit: 1, sort: 'lifeTime' });
    const first = getSessionReview(1, query, now);
    expect(first).toMatchObject({ count: 8, earlyDeaths: 2, combined: review.combined, chart: review.chart });
    expect(first.rows.map(b => b.lifeTime)).toEqual([119]);
    expect(getSessionReview(1, { ...query, offset: 1 }, now).rows[0].lifeTime).toBe(40);
    expect(getSessionReview(1, { ...query, period: 'library', limit: 10 }, now).rows).toHaveLength(8);
  });

  it('splits only after 30 minutes and shows dates for just the selected vehicle', () => {
    const start = midnight + 60 * MINUTE;
    insertBattles([
      battle(midnight - MINUTE),
      battle(midnight + 28 * MINUTE, { bonusType: 3 }),
      battle(start), battle(start + 30 * MINUTE, { result: 'incomplete', duration: 0 }),
      battle(start + 52 * MINUTE, { tankKey: 'other', tankId: 72, result: 'draw', duration: 600 }),
      battle(start + 54 * MINUTE, { result: 'loss', statsEstimated: true, duration: 0 }),
      battle(start + 70 * MINUTE, { accountId: 2 }),
    ]);
    const sessions = getSessions(1, 10, now.getTime());
    expect(sessions).toHaveLength(2);
    expect(sessions[0]).toMatchObject({
      startedAt: start, endedAt: start + 62 * MINUTE, total: 4, battles: 3, reports: 2,
      wins: 1, losses: 1, draws: 1, netCredits: 9000, rated: 2,
    });
    const vehicle = getSessionReview(1, { period: 'last', tankKey: 'other' }, now);
    expect(vehicle).toMatchObject({ total: 1, startedAt: start + 52 * MINUTE, endedAt: start + 62 * MINUTE });
    expect(vehicle.tanks).toHaveLength(2);
    const previous = getSessionReview(1, { period: 'last', sessionStart: sessions[1].startedAt }, now);
    expect(previous.rows.map(r => r.playedAt)).toEqual([midnight - MINUTE]);
    expect(getSessions(1, 1, now.getTime())).toHaveLength(1);
    expect(getSessions(2, 1, now.getTime())[0].total).toBe(1);
  });

  it('keeps the counter sample available but dates only the visible reports on a filtered tank and map', () => {
    const first = midnight - 14 * DAY;
    insertBattles([
      battle(first - DAY, { result: 'incomplete', duration: 0 }),
      battle(first, { source: 'report' }),
      battle(first + DAY, { source: 'dossier', statsEstimated: true, damage: 900 }),
      battle(midnight, { tankKey: 'other', tankId: 72 }),
      battle(midnight, { mapName: 'Lakeville' }),
    ]);
    const query = { period: 30, tankKey: 'key', mapName: 'Mines' } as const;
    const all = getSessionReview(1, query, now);
    const exact = getSessionReview(1, { ...query, reportsOnly: true }, now);
    expect(all).toMatchObject({ count: 3, startedAt: first - DAY, endedAt: first + DAY + 5 * MINUTE });
    expect(all.tanks.find(t => t.key === query.tankKey)?.starts).toBe(3);
    expect(exact).toMatchObject({
      count: 1, total: 3, startedAt: first, endedAt: first + 5 * MINUTE,
      combined: all.combined, reports: { battles: 1, totalNetCredits: 4500 },
    });
    expect(exact.rows).toEqual(exact.chart);
    expect(exact.rows[0].playedAt).toBe(first);
    expect(getSessionReview(1, { ...query, tankKey: 'missing' }, now))
      .toMatchObject({ count: 0, startedAt: null, endedAt: null });
  });

  it('keeps the chart on the newest 30 reports regardless of log size, order and offset', () => {
    insertBattles(Array.from({ length: 42 }, (_, i) =>
      battle(midnight + i, { result: i === 41 ? 'incomplete' : 'win' })));
    const query = { period: 'all', reportsOnly: true } as const;
    const latest = getSessionReview(1, { ...query, sort: 'playedAt', limit: 35 }, now);
    expect(latest.rows.map(b => b.playedAt)).toEqual(Array.from({ length: 35 }, (_, i) => midnight + 40 - i));
    expect(latest.chart).toEqual(latest.rows.slice(0, 30).reverse());
    const page = getSessionReview(1, { ...query, ascending: true, offset: 2, limit: 3 }, now);
    expect(page.chart).toEqual(latest.chart);
    expect(page.rows.map(b => b.playedAt)).toEqual([midnight + 2, midnight + 3, midnight + 4]);
    expect(getSessionReview(1, { period: 'all', limit: 1 }, now).chart.at(-1)?.result).toBe('incomplete');
  });

  it('keeps long sessions intact without returning all their reports or chart points', () => {
    insertBattles(Array.from({ length: 2050 }, (_, i) => battle(midnight - i * MINUTE, { survived: true })));
    expect(getSessions(1, 1, now.getTime())[0]).toMatchObject({ battles: 2050, total: 2050 });
    const review = getSessionReview(1, { period: 'all', limit: 3 }, now);
    expect(review.rows).toHaveLength(3);
    expect(review.chart).toHaveLength(30);
    expect(review.chart[0].playedAt).toBe(midnight - 29 * MINUTE);
    expect(review.chart.at(-1)?.playedAt).toBe(midnight);
    expect(review.comparisons[0].recent.battles).toBe(2050);
  });

  it('keeps every vehicle on the session strip and rates the same selection as the tank filter', () => {
    const tankId = 42017, tankKey = 'usa-A168_XM_57';
    const xm = { tankId, tankKey, tankName: 'XM57' };
    saveWgDataCache(1, [], { [tankId]: { tank_id: tankId, name: 'XM57', tag: 'A168_XM_57', tier: 8, type: 'AT-SPG' } }, 'EU');
    restoreVehicleLookups(1, 'EU');
    insertBattles([
      battle(midnight - 40 * MINUTE, { tankKey: 'earlier' }),
      battle(midnight, { ...xm, marksOnGun: 2, markOfMastery: 2, damage: 1000, result: 'draw' }),
      battle(midnight + 1, { ...xm, marksOnGun: 2, damage: 3000, assist: 0 }),
      battle(midnight + 2, { ...xm, statsEstimated: true, source: 'dossier', result: 'loss', damage: 500, xp: 9000, markOfMastery: 4 }),
      ...Array.from({ length: 31 }, (_, i) => battle(midnight + 3 + i, { markOfMastery: 4 })),
      battle(midnight + 40, { tankKey: 'pending', result: 'incomplete', marksOnGun: 1 }),
      battle(midnight + 41, { accountId: 2, tankKey: 'other' }),
      battle(midnight + 42, { bonusType: 27, vehicleCount: 2, tankKey: 'multiple' }),
    ]);
    const query = { period: 'last', limit: 1, earlyOnly: true } as const;
    const session = getSessionReview(1, query, now, 'EU');
    expect(session.chart.some(b => b.tankKey === tankKey)).toBe(false);
    expect(session).toMatchObject({
      count: 35, totalXp: 33000, markedTanks: 1, sessionTanks: [
        { key: 'pending', battles: 0, starts: 1, wnx: null },
        { key: 'key', battles: 31, bestMastery: 4 },
        { key: tankKey, tier: 8, starts: 3, battles: 3, wins: 1, draws: 1, losses: 1, avgDamage: 1500, wnxEstimated: true, bestMastery: 2 },
      ],
    });
    const filtered = getSessionReview(1, { ...query, tankKey }, now, 'EU');
    expect(filtered).toMatchObject({ totalXp: 2000, markedTanks: 1, count: 3 });
    expect(filtered.sessionTanks).toEqual(session.sessionTanks);
    expect(filtered.tanks.find(t => t.key === tankKey)).toMatchObject({ tankId, tier: 8, type: 'AT-SPG' });
    expect(filtered.sessionTanks?.at(-1)?.wnx).toBe(filtered.combined.wnx);
    const full = getSessionReview(1, { ...query, tankKey, reportsOnly: true }, now, 'EU');
    expect(full.sessionTanks).toMatchObject([{ key: 'key' },
      { key: tankKey, battles: 2, starts: 2, avgDamage: 2000, avgAssist: 250, wnxEstimated: false, wnx: filtered.reports.wnx }]);
    expect(getSessionReview(1, { period: 'last', sessionStart: midnight - 40 * MINUTE }, now).sessionTanks)
      .toMatchObject([{ key: 'earlier' }]);
    expect(getSessionReview(1, { period: 1 }, now, 'EU').sessionTanks).toEqual(session.sessionTanks);
    for (const period of [3, 7, 30, 'all'] as const) {
      const range = getSessionReview(1, { period, tankKey, limit: 1 }, now, 'EU');
      expect(range.count).toBe(3);
      expect(range.sessionTanks).toMatchObject([...session.sessionTanks!, { key: 'earlier' }]);
      expect(getSessionReview(1, { period, reportsOnly: true, tankKey }, now, 'EU').sessionTanks)
        .toMatchObject([...full.sessionTanks!, { key: 'earlier' }]);
    }
    expect(getSessionReview(1, { period: 'library' }, now).sessionTanks).toBeUndefined();
  });

  it('limits period cards to the chosen local dates and map, even with an empty tank selection', () => {
    insertBattles([
      battle(midnight - 3 * DAY, { tankKey: 'older' }),
      battle(midnight - 2 * DAY, { tankKey: 'first' }),
      battle(midnight, { tankKey: 'second' }),
      battle(midnight + MINUTE, { tankKey: 'first', mapName: 'Cliff' }),
    ]);
    const range = getSessionReview(1, { period: 3, mapName: 'Mines', tankKey: 'older' }, now);
    expect(range.count).toBe(0);
    expect(range.sessionTanks).toMatchObject([{ key: 'second', starts: 1 }, { key: 'first', starts: 1 }]);
    expect(getSessionReview(1, { period: 'all', day: '2026-03-29' }, now).sessionTanks)
      .toMatchObject([{ key: 'first', starts: 1 }, { key: 'second', starts: 1 }]);
    expect(getSessionReview(1, { period: 'all', fromMs: midnight + MINUTE }, now).sessionTanks)
      .toMatchObject([{ key: 'first', starts: 1 }]);
  });

  it('keeps legacy and special modes available in the library without rating them', () => {
    insertBattles([battle(midnight, { bonusType: undefined }), battle(midnight + 1, { bonusType: 23 })]);
    expect(getSessions(1)).toEqual([]);
    expect(getSessionReview(1, { period: 'last' }, now)).toMatchObject({ count: 0, startedAt: null, rows: [] });
    const library = getSessionReview(1, { period: 'library' }, now);
    expect(library).toMatchObject({ count: 2, comparisons: [], chart: [], combined: { battles: 0 } });
    expect(library.rows.every(r => r.wn8 == null)).toBe(true);
  });

  it('uses the same complete reports, local day and map across economy, vehicle and history', () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    insertBattles([
      battle(midnight - 1), battle(midnight), battle(midnight + 1, { result: 'draw' }),
      battle(midnight + 2, { statsEstimated: true, netCredits: 500000 }),
      battle(midnight + 3, { result: 'incomplete' }),
      battle(midnight + 4, { bonusType: 2 }), battle(midnight + 5, { accountId: 2 }),
      battle(midnight - 40 * DAY, { mapName: 'Old' }), battle(midnight - 41 * DAY, { mapName: 'Old' }),
      battle(now.getTime() + 1), battle(midnight + 6, { mapName: 'Lake', tankKey: 'other' }),
    ]);
    expect(getEconomy(1, { period: 1 }).days).toEqual([
      { day: '2026-03-29', battles: 3, wins: 2, netCredits: 13500, grossCredits: 15000, totalRepairs: 600 },
    ]);
    expect(getReplayMapStats(1, DAY)[0]).toMatchObject({ mapName: 'Mines', battles: 2, draws: 1, losses: 0 });
    expect(getReplayTankStats(1, DAY, () => expected, () => undefined)[0]).toMatchObject({
      reports: 2, battles: 2, tankId: 71, wins: 1, losses: 0, draws: 1, avgSpots: 1, hasExpectedValues: true,
    });
    expect(getReplayTankContext(1, 'WG Name', 30 * DAY, 'key')?.mapStats).toMatchObject([{ mapName: 'Mines', battles: 3 }]);
    const day = getSessionReview(1, { period: 'all', day: '2026-03-29', mapName: 'Mines', reportsOnly: true }, now);
    expect(day).toMatchObject({ count: 2, total: 4, reports: { battles: 2, totalNetCredits: 9000 }, combined: { battles: 3 } });
  });
});

describe('WG balance history', () => {
  const eu = { accountId: 1, region: 'EU' };
  const na = { ...eu, region: 'NA' };
  const at = now.getTime();
  it('records only after opt-in, separates owners, expires old readings and erases just the selected history', () => {
    const sample = { syncedAt: at, credits: 990 };
    recordBalance(eu, sample);
    expect(creditHistory(eu, 'read', at)).toEqual({ enabled: false, readings: [] });
    for (const owner of [na, eu]) {
      creditHistory(owner, 'enable', at);
      recordBalance(owner, { ...sample, syncedAt: at - 1 });
      recordBalance(owner, sample);
      recordBalance(owner, sample);
      expect(creditHistory(owner, 'read', at).readings).toHaveLength(1);
    }
    expect(creditHistory({ ...eu, accountId: 2 }, 'read', at).readings).toHaveLength(0);
    expect(creditHistory(eu, 'erase', at)).toEqual({ enabled: false, readings: [] });
    recordBalance(eu, sample);
    expect(creditHistory(eu, 'enable', at).readings).toHaveLength(0);
    expect(creditHistory(na, 'read', at).readings).toHaveLength(1);
    expect(creditHistory(na, 'read', at + 31 * DAY).readings).toHaveLength(0);
  });

  it('reconciles by end time once and updates after late reports without attributing estimates or other modes', () => {
    creditHistory(eu, 'enable', midnight);
    for (const i of [0, 5, 10]) recordBalance(eu, { syncedAt: midnight + i * MINUTE, credits: i ? 0 : 5000 });
    insertBattles([
      battle(midnight - 5 * MINUTE), battle(midnight), battle(midnight + 6 * MINUTE),
      battle(midnight + 1, { duration: 0 }), battle(midnight, { statsEstimated: true }),
      battle(midnight, { source: 'wg' }), battle(midnight, { result: 'incomplete' }),
      battle(midnight, { bonusType: 27 }), battle(midnight, { accountId: 2 }),
      { ...battle(midnight), region: 'NA' },
    ]);
    const read = () => creditHistory(eu, 'read', at).readings.map(s => [s.credits, s.battles, s.net]);
    expect(read()).toEqual([[5000, 0, 0], [0, 1, 4500], [0, 0, 0]]);
    insertBattles([battle(midnight + 5 * MINUTE, { source: 'report', netCredits: -100 })]);
    expect(read()).toEqual([[5000, 0, 0], [0, 1, 4500], [0, 1, -100]]);
  });

  it('rejects forged balances, extra fields and other owners at the bridge', async () => {
    registerHandlers(() => true);
    const call = handlers.get('economy:history')!;
    await expect(call(null, 'NA:1', 'enable')).rejects.toThrow();
    await expect(call(null, 'EU:1', 'enable', 500)).rejects.toThrow();
    await expect(call(null, 'EU:1', { credits: 1200 })).rejects.toThrow();
    await expect(call(null, 'EU:1', 'read')).resolves.toEqual({ enabled: false, readings: [] });
  });
});

describe('credit goals', () => {
  const eu = { accountId: 1, region: 'EU' };
  const create = { type: 'add', balance: 10000, target: 20000, name: 'IS-7', monitor: true } as const;
  const status = { type: 'status' } as const;
  it('keeps linked-only goals without storing a WG balance or fabricating offline progress', () => {
    const plan = creditGoals(eu, { ...create, balance: null }, midnight);
    expect(plan?.monitor).toBe(plan?.goals[0].id);
    expect(getDb().prepare('SELECT opening, since FROM credit_balances').get()).toEqual({ opening: 0, since: 0 });
    insertBattles([battle(midnight + 1)]);
    expect(creditGoals(eu, status, now.getTime())).toMatchObject({ battles: 0, net: 0, since: 0 });
    expect(creditGoals(eu, { type: 'balance', balance: 0 }, midnight)?.since).toBe(midnight);
    expect(creditGoals(eu, status, now.getTime())).toMatchObject({ battles: 1, net: 4500 });
  });

  it('counts later full reports across sessions, including losses, exactly once', () => {
    const read = () => creditGoals(eu, status, now.getTime());
    expect(read()).toBeNull();
    creditGoals(eu, create, midnight);
    const late = { ...battle(midnight + 2 * MINUTE), region: 'EU', source: 'replay' as const };
    const win = { ...battle(midnight + 60 * MINUTE), region: 'EU', source: 'replay' as const };
    insertBattles([
      battle(midnight - 1), battle(midnight),
      { ...late, result: 'incomplete' }, win, battle(midnight + 10 * MINUTE, { netCredits: -1000, result: 'loss' }),
      battle(midnight + 3, { statsEstimated: true }), battle(midnight + 4, { source: 'dossier' }),
      battle(midnight + 5, { bonusType: 27 }), battle(midnight + 6, { vehicleCount: 2 }),
      { ...battle(midnight + 7), region: 'NA' }, battle(midnight + 8, { accountId: 2 }), battle(now.getTime() + 1),
    ]);
    expect(read()).toMatchObject({ opening: 10000, battles: 2, net: 3500, balance: 13500 });
    insertBattles([late, win, late]);
    expect(read()).toMatchObject({ battles: 3, balance: 18000 });
    insertBattles([{ ...win, netCredits: -2500 }]);
    expect(read()).toMatchObject({ battles: 3, balance: 11000 });
    creditGoals(eu, { type: 'balance', balance: 0 }, midnight + 61 * MINUTE);
    insertBattles([{ ...win, netCredits: 800 }, battle(midnight + 62 * MINUTE, { netCredits: -500 })]);
    expect(read()).toMatchObject({ battles: 1, balance: -500 });
  });

  it('shares one balance, switches the Monitor pin and keeps owners separate', () => {
    const na = { ...eu, region: 'NA' };
    const first = creditGoals(eu, create)!;
    const second = creditGoals(eu, { ...create, name: 'Crew', balance: undefined, monitor: false })!;
    const id = second.goals[1].id;
    expect(second.monitor).toBe(first.goals[0].id);
    expect(creditGoals(na, status)).toBeNull();
    expect(creditGoals({ ...eu, accountId: 2 }, status)).toBeNull();
    creditGoals(na, create);
    expect(() => creditGoals(na, { type: 'monitor', id })).toThrow();
    expect(() => creditGoals(eu, create)).toThrow();
    expect(creditGoals(eu, { type: 'monitor', id })?.monitor).toBe(id);
    const edited = creditGoals(eu, { type: 'edit', id, name: 'New', target: 9000 });
    expect(edited?.goals[1]).toEqual({ id, name: 'New', target: 9000 });
    expect(edited?.since).toEqual(first.since);
    expect(creditGoals(eu, { type: 'monitor', id: null })?.monitor).toBeNull();
    creditGoals(eu, { type: 'monitor', id });
    expect(creditGoals(eu, { type: 'remove', id })).toMatchObject({ goals: first.goals, monitor: null });
    expect(creditGoals(eu, { type: 'remove', id: first.goals[0].id })).toBeNull();
    expect(creditGoals(na, status)?.goals).toHaveLength(1);
  });

  it('uses only the latest full replay for the player and region to confirm a historical Premium bonus', () => {
    const replay = { ...battle(midnight, { source: 'replay' }), region: 'EU', replayEvidence: { premiumCredits: true as const } };
    insertBattles([replay, battle(midnight + 1, { source: 'report' })]);
    const read = () => creditOverview(eu, status, now.getTime()).premiumBattleAt;
    expect(read()).toBe(midnight);
    expect(creditOverview({ ...eu, region: 'NA' }, status, now.getTime()).premiumBattleAt).toBeNull();
    expect(creditOverview({ ...eu, accountId: 2 }, status, now.getTime()).premiumBattleAt).toBeNull();
    insertBattles([battle(midnight + 2, { source: 'replay' })]);
    expect(read()).toBeNull();
  });

  it('keeps garage totals, hourly advice and the opened report consistent across replay keys', () => {
    insertBattles([
      ...Array.from({ length: 5 }, (_, i) => battle(midnight + i)),
      battle(midnight + 10, { tankKey: 'old', credits: 9000, netCredits: 8300, duration: 0 }),
      battle(midnight + 11, { tankKey: 'other', tankId: 73 }),
      battle(midnight + 12, { tankKey: 'ambiguous', tankId: 71 }),
      battle(midnight + 13, { tankKey: 'ambiguous', tankId: 73 }),
    ]);
    const { vehicles } = creditOverview(eu, status, now.getTime());
    const [row] = garageRows([{ id: 71, name: 'Tank' }], vehicles)!;
    expect(row.result).toMatchObject({ battles: 6, net: 30800, timed: 5, timedNet: 22500, seconds: 1500 });
    expect(hourlyEarners([row.result!])[0].hourly).toBe(54000);
    expect(vehicles.find(v => v.key === 'old')?.battles).toBe(1);
    const report = getEconomy(1, { period: 30, tankId: 71 }, 'EU', now);
    expect(report.totals).toMatchObject({ battles: 6, net: 30800, hourly: 54000 });
    expect(report.tanks).toHaveLength(1);
    expect(report.tanks[0]).toMatchObject({
      battles: 6, timed: 5, net: 30800, gross: 34000, repairs: 1200, hourly: 54000,
      reportGroups: [{ key: 'key', battles: 5 }, { key: 'old', battles: 1 }],
    });
    expect(report.days[0].tankKeys).toEqual(['key', 'old']);
  });

  it('returns recent full reports for garage comparisons even without a goal', () => {
    for (let i = 0; i < 5; i++) insertBattles([
      battle(midnight + i), battle(midnight + 100 + i, { tankKey: 'loss', netCredits: -1 }),
      battle(midnight + 200 + i, { tankKey: 'few', statsEstimated: i === 4 }),
      battle(midnight - 32 * DAY + i, { tankKey: 'old' }),
    ]);
    const result = creditOverview(eu, status, now.getTime());
    expect(result.plan).toBeNull();
    expect(result.vehicles).toEqual([
      { key: 'key', tankId: 71, name: 'Tank', battles: 5, net: 22500, timed: 5, timedNet: 22500, seconds: 1500 },
      { key: 'few', tankId: 71, name: 'Tank', battles: 4, net: 18000, timed: 4, timedNet: 18000, seconds: 1200 },
      { key: 'loss', tankId: 71, name: 'Tank', battles: 5, net: -5, timed: 5, timedNet: -5, seconds: 1500 },
    ]);
  });

  it('checks the active player and rejects malformed mutations at the bridge', async () => {
    registerHandlers(() => true);
    const call = (action: unknown, owner = 'EU:1') => handlers.get('economy:goals')!(null, owner, action);
    await expect(call(create, 'NA:1')).rejects.toThrow();
    for (const patch of [{ name: ' ' }, { target: 0 }, { balance: -1 }, { balance: undefined },
      { target: 3.14 }, { target: 2 ** 54 }, { monitor: 1 }, { since: 0 }, { accountId: 1 }]) {
      await expect(call({ ...create, ...patch })).rejects.toThrow();
    }
    await expect(call(status)).resolves.toEqual({ plan: null, vehicles: [], premiumBattleAt: null });
    await expect(call(create)).resolves.toMatchObject({ plan: { opening: 10000, goals: [{ name: 'IS-7' }] } });
  });
});

describe('economy', () => {
  it('changes only the verified base bonus for the selected replays, leaving expenses and other rewards alone', () => {
    const replay = battle(midnight, { source: 'replay', credits: 10000, netCredits: 7500 });
    insertBattles([
      { ...replay, replayEvidence: { premiumBase: 3001, premiumCredits: true } },
      { ...battle(midnight + 1, { source: 'replay', tankKey: 'second' }), replayEvidence: { premiumBase: 2000 } },
      { ...battle(midnight + 2, { source: 'replay' }), replayEvidence: { premiumCredits: true } },
      { ...battle(midnight + 3, { source: 'replay', accountId: 2 }), replayEvidence: { premiumBase: 1000 } },
      battle(midnight + 4, { source: 'report' }),
    ]);
    expect(getEconomy(1, { period: 1 }, 'EU', now).premiumComparison)
      .toEqual({ battles: 2, applied: 1, withBonus: 13000, withoutBonus: 10499 });
    expect(getEconomy(1, { period: 1, tankKey: 'key' }, 'EU', now).premiumComparison)
      .toEqual({ battles: 1, applied: 1, withBonus: 7500, withoutBonus: 5999 });
  });

  it('reconciles itemised and legacy costs and weights hourly earnings by measured seconds', () => {
    insertBattles([
      battle(midnight - 1, { netCredits: 800 }),
      battle(midnight, { ammoCost: 200, consumableCost: 100, duration: 600 }),
      battle(midnight + MINUTE, { credits: 800, netCredits: -500, result: 'loss', duration: 300 }),
      battle(midnight + 2 * MINUTE, { credits: 500, netCredits: 300, duration: 0, ammoCost: 0, consumableCost: 0 }),
      battle(midnight + 3 * MINUTE, { source: 'wg' }),
      battle(midnight + 4 * MINUTE, { vehicleCount: 2 }),
    ]);
    const result = getEconomy(1, { period: 1 }, 'EU', now);
    expect(result.previous).toMatchObject({ battles: 1, net: 800 });
    expect(result.totals).toMatchObject({
      battles: 3, gross: 6300, net: 4300, repairs: 600, ammo: 200, consumables: 100, unsplit: 1100, detailed: 2,
      timed: 2, hourly: 16000, average: 1433, profitable: 2, best: 4500, worst: -500, median: 300,
      perShot: 25, perDamage: 333, winNet: 2400, lossNet: -500,
    });
    expect(result.timeline?.map(b => b.netCredits)).toEqual([4500, -500, 300]);
    expect(result.distribution.map(b => b.battles)).toEqual([1, 2]);
    expect(result.damage).toEqual([{ start: 2000, battles: 3, average: 1433 }]);
    expect(result.tanks[0].wn8).toBeTypeOf('number');
  });

  it('uses the previous session and never treats an unavailable classification as standard', () => {
    saveWgDataCache(1, [], { 71: { tank_id: 71, tag: 'key', name: 'Tank', type: 'heavyTank', tier: 8, is_premium: false } });
    restoreVehicleLookups(1);
    insertBattles([
      battle(midnight - 60 * MINUTE, { netCredits: 100 }),
      battle(midnight, { netCredits: -100, duration: 0, damage: 0 }),
      battle(midnight + 29 * MINUTE, { result: 'incomplete' }),
      battle(midnight + 55 * MINUTE, { duration: 0, damage: 0 }),
      battle(midnight + 56 * MINUTE, { tankId: 73, tankKey: 'other', tankName: 'Other' }),
    ]);
    const result = getEconomy(1, { period: 'last', type: 'heavyTank', tier: 8, premium: false }, 'EU', now);
    expect(result.vehicles).toHaveLength(2);
    expect(result.days[0].tankKeys).toEqual(['key']);
    expect(result.totals).toMatchObject({ battles: 2, median: 2200, hourly: null, perShot: null, perDamage: null });
    expect(result.previous?.net).toBe(100);
    expect(getEconomy(1, { period: 'all', premium: false }, 'EU', now).totals?.battles).toBe(3);
    expect(getEconomy(1, { period: 'all', premium: true }, 'EU', now).totals).toBeNull();
    expect(getEconomy(1, { period: 'all', tankKey: 'other' }, 'EU', now).totals?.battles).toBe(1);
  });

  it('adds costs on rescan without touching correction time, then replaces them on correction', () => {
    const row = battle(midnight, { source: 'replay' });
    insertBattles([row]);
    getDb().exec('UPDATE battles SET updated_at = 123');
    const read = () => getBattleByArenaId(1, row.arenaId);
    expect(read()).toMatchObject({ ammoCost: null, consumableCost: null });
    const parsed = { ...row, ammoCost: 200, consumableCost: 100, region: 'EU' };
    insertBattles([parsed]);
    expect(read()).toMatchObject({ ammoCost: 200, consumableCost: 100, updatedAt: 123 });
    expect(insertBattles([parsed])).toBe(0);
    insertBattles([{ ...parsed, region: 'NA', ammoCost: 0, consumableCost: 300 }]);
    expect(read()?.ammoCost).toBe(200);
    insertBattles([{ ...parsed, ammoCost: 500, netCredits: 4200 }]);
    expect(read()).toMatchObject({ ammoCost: 500, netCredits: 4200 });
  });

  it('ranks hourly earnings after five timed battles and keeps smaller samples available', () => {
    let minute = 0;
    function series(tankKey: string, count: number, netCredits: number, timed = count) {
      const tankId = 100 + minute;
      return Array.from({ length: count }, (_, i) => battle(midnight + minute++ * MINUTE, {
        tankId, tankKey, tankName: tankKey, credits: netCredits + 500, netCredits, duration: i < timed ? 300 : 0,
      }));
    }
    insertBattles([
      ...series('single', 1, 120000), ...series('pair', 2, 90000), ...series('partial', 5, 80000, 4),
      ...series('regular', 5, 50000), ...series('other', 6, 20000),
    ]);
    const { tanks } = getEconomy(1, { period: 1 }, 'EU', now);
    const keys = (rows: typeof tanks) => rows.map(t => t.key);
    const original = keys(tanks);
    const { ranked, below } = rankVehicles(tanks, 'hourly', false);
    expect(keys(ranked)).toEqual(['regular', 'other']);
    expect(keys(below)).toEqual(['partial', 'pair', 'single']);
    expect(keys(rankVehicles(tanks, 'average', true).ranked)).toEqual(['other', 'regular', 'partial']);
    expect(rankVehicles(tanks, 'hourly', false, 1).ranked[0].key).toBe('single');
    expect(rankVehicles(tanks, 'hourly', false, 10).below).toHaveLength(5);
    expect(keys(tanks)).toEqual(original);
  });

  it.each([[500, 600, true], [501, 600, false], [505, 606, true]] as const)(
    'compares ammo totals of %i and %i without rounding the averages', (previous, current, expected) => {
      for (const [day, total] of [[midnight - DAY, previous], [midnight, current]]) {
        for (let i = 0; i < 5; i++) {
          const ammoCost = i ? 100 : total - 400;
          insertBattles([battle(day + i * MINUTE, { ammoCost, consumableCost: 300 - ammoCost })]);
        }
      }
      const tips = insights(getEconomy(1, { period: 1 }, 'EU', now));
      expect(tips.some(t => t.includes('20.0% more on ammo'))).toBe(expected);
    });

  it('compares qualified vehicles, checks matching prior costs and excludes small samples from advice', () => {
    for (let i = 0; i < 5; i++) {
      insertBattles([
        battle(midnight - (i + 1) * MINUTE, { ammoCost: 100, consumableCost: 200 }),
        battle(midnight + i * MINUTE, { ammoCost: 200, consumableCost: 100 }),
        battle(midnight + (i + 10) * MINUTE, { tankId: 73, tankKey: 'other', tankName: 'Other', netCredits: -1800 }),
      ]);
    }
    insertBattles([battle(midnight + 30 * MINUTE, { tankId: 74, tankKey: 'tiny', tankName: 'Tiny', credits: 100000, netCredits: 99000 })]);
    const result = getEconomy(1, { period: 1 }, 'EU', now);
    const tips = insights(result);
    expect(tips[0]).toContain('Tank earned');
    expect(tips[1]).toContain('2 battles');
    expect(tips[2]).toContain('100.0% more');
    expect(insights(getEconomy(1, { period: 1, tankKey: 'tiny' }, 'EU', now))[0]).toContain('five full reports');
  });
});

describe('training and history', () => {
  it('orders the log by translated map name before pagination and keeps the original map filter', () => {
    insertBattles([battle(midnight, { mapName: 'Airfield' }), battle(midnight + MINUTE, { mapName: 'Mines' })]);
    const query = { period: 7, sort: 'mapName', ascending: true, limit: 1 } as const;
    const pl = getSessionReview(1, query, now, 'EU', 'pl');
    expect(pl.rows[0].mapName).toBe('Mines');
    expect(getSessionReview(1, { ...query, offset: 1 }, now, 'EU', 'pl').rows[0].mapName).toBe('Airfield');
    expect(getSessionReview(1, query, now, 'EU', 'en').rows[0].mapName).toBe('Airfield');
    expect(getSessionReview(1, { ...query, mapName: pl.rows[0].mapName }, now, 'EU', 'pl').count).toBe(1);
  });

  it('excludes earlier reports for another vehicle sharing the replay key from damage comparisons', () => {
    for (let i = 0; i < 5; i++) insertBattles([
      battle(midnight - 8 * DAY + i, { tankId: 73, damage: 3000 }),
      battle(midnight + i, { tankId: 71, damage: 800 }),
    ]);
    const read = () => getSessionReview(1, { period: 7 }, now, 'EU').comparisons[0];
    expect(read().baseline.battles).toBe(0);
    insertBattles([battle(midnight - 9 * DAY, { tankId: 71, damage: 905 })]);
    expect(read().baseline).toMatchObject({ battles: 1, totalDamage: 905 });
    insertBattles([battle(midnight + 10, { tankId: 73 })]);
    expect(read().baseline.battles).toBe(0);
  });

  it('compares a tank to its preceding 30 full random games and reads the first five after the start', () => {
    insertBattles([
      ...Array.from({ length: 31 }, (_, i) => battle(midnight - (31 - i) * MINUTE, { damage: i === 0 ? 50 : 1000, lifeTime: 180 })),
      battle(midnight - 2, { statsEstimated: true }), battle(midnight - 1, { bonusType: 2 }),
      battle(midnight, { result: 'incomplete' }), battle(midnight + 1, { statsEstimated: true }),
      ...Array.from({ length: 8 }, (_, i) => battle(midnight + 2 + i, { lifeTime: [0, 900, 120][i] ?? 100 })),
    ]);
    const query = { period: 'all', tankKey: 'key', reportsOnly: true, fromMs: midnight, ascending: true, limit: 5 } as const;
    const review = getSessionReview(1, query, now);
    expect(review).toMatchObject({ count: 8, total: 10 });
    expect(review.rows.map(r => r.playedAt)).toEqual([2, 3, 4, 5, 6].map(n => midnight + n));
    expect(review.comparisons[0]).toMatchObject({
      baseline: { battles: 30, avgDamage: 1000, earlyDeaths: 0 },
      recent: { battles: 8, avgDamage: 2000, validLifetime: 6, earlyDeaths: 5, avgKills: 1, survivalRate: 0 },
    });
    expect(review.insights).toBeUndefined();
    expect(getPreviousReports(1, 71, midnight, 3).map(r => r.damage)).toEqual([1000, 1000, 1000]);
  });

  it('keeps all-time results bounded across hundreds of tanks without inventing a baseline', () => {
    insertBattles(Array.from({ length: 600 }, (_, i) => battle(midnight + i, { tankKey: 'key-' + (i % 100) })));
    const review = getSessionReview(1, { period: 'all', limit: 2 }, now);
    expect(review.comparisons).toHaveLength(100);
    expect(review.sessionTanks).toHaveLength(100);
    expect(review.insights).toBeUndefined();
    expect(review.rows).toHaveLength(2);
  });

  it('recomputes the last battle delta from all totals even for a sorted page and a different tank', () => {
    const query = { period: 'last', limit: 1, sort: 'damage' } as const;
    insertBattles([battle(midnight, { damage: 3001 })]);
    expect(getSessionReview(1, query, now).lastChange).toBeUndefined();
    insertBattles(Array.from({ length: 31 }, (_, i) =>
      battle(midnight + (i + 1) * MINUTE, { damage: 1100, assist: 10, result: 'loss' })));
    const prior = getSessionReview(1, query, now).reports;
    insertBattles([battle(midnight + 32 * MINUTE, {
      tankKey: 'scout', tankId: 73, damage: 300, assist: 2200, kills: 0, spotted: 5, result: 'win',
    })]);
    const full = getSessionReview(1, query, now);
    expect(full.rows[0].damage).toBe(3001);
    expect(full.chart).toHaveLength(30);
    expect(full.reports.battles).toBe(33);
    expect(full.lastChange).toEqual({
      damage: full.reports.avgDamage - prior.avgDamage,
      assist: full.reports.avgAssist - prior.avgAssist,
      wn8: full.reports.wn8! - prior.wn8!,
    });
    expect(full.lastChange!.damage).toBeLessThan(0);
    expect(full.lastChange!.assist).toBeGreaterThan(0);
    expect(full.lastChange!.wn8).toBeLessThan(0);
    expect(getSessionReview(1, { period: 1 }, now).lastChange).toBeUndefined();
    insertBattles([battle(midnight + 33 * MINUTE, { result: 'incomplete' })]);
    expect(getSessionReview(1, query, now).lastChange).toBeUndefined();
    expect(getSessionReview(1, { ...query, reportsOnly: true }, now).lastChange).toEqual(full.lastChange);
  });

  it('never invents a rating delta without a rating for both the latest and earlier sample', () => {
    insertBattles([
      battle(midnight, { tankKey: 'unknown', tankId: 900, damage: 100 }),
      battle(midnight + MINUTE, { damage: 200 }),
    ]);
    const review = () => getSessionReview(1, { period: 'last' }, now);
    expect(review().lastChange).toEqual({ damage: 50, assist: 0, wn8: null });
    insertBattles([battle(midnight + 2 * MINUTE, { tankKey: 'unknown', tankId: 900, damage: 600 })]);
    expect(review().lastChange).toEqual({ damage: 150, assist: 0, wn8: null });
    insertBattles([battle(midnight + 3 * MINUTE, { statsEstimated: true, source: 'wg' })]);
    expect(review().lastChange).toBeUndefined();
  });

  it('explains 4/8 early exits vs 3/30 on E 50 M and pages the evidence independently of the visible log', () => {
    const tank = { tankKey: 'germany-E_50_M', tankName: 'E 50 M' };
    const game = (minutes: number, patch: Partial<BattleRecord>) =>
      battle(midnight + minutes * MINUTE, { ...tank, ...patch });
    const earlier = Array.from({ length: 30 }, (_, i) =>
      game(-1_440 + i * 6, { damage: 2470, lifeTime: i < 3 ? 90 : 220 }));
    const current = Array.from({ length: 8 }, (_, i) =>
      game(i * 6, { damage: i % 2 ? 2640 : 1000, result: i % 2 ? 'win' : 'loss', lifeTime: i % 2 ? 230 : 94 }));
    const other = game(50, { accountId: 2 });
    const missing = [
      game(44, { source: 'wg' }), game(45, { source: 'dossier' }), game(46, { statsEstimated: true }),
      game(47, { result: 'incomplete', duration: 0 }),
    ];
    insertBattles([...earlier, ...current, other, ...missing, game(48, { bonusType: 3 })]);
    insertBattles(current);
    const review = getSessionReview(1, { period: 'last', reportsOnly: true, limit: 1, offset: 4 }, now);
    expect(review).toMatchObject({ total: 12, count: 8, reports: { battles: 8, avgDamage: 1820 } });
    expect(review.rows).toHaveLength(1);
    const coach = review.insights![0];
    expect(coach).toMatchObject({
      family: 'opening', direction: 'down', name: 'E 50 M', key: tank.tankKey, target: 120, canTrain: true,
    });
    expect(coach.reason).toContain('4 of 8');
    expect(coach.reason).toContain('3 of 30');
    expect(coach.reason).toContain('1,820 vs 2,470');
    expect(coach.detail).toContain('4 of 12');
    expect(coach.detail).toContain('rose 40 percentage points');
    expect(coach.instruction).toContain('Before your first shot');
    expect(coach.evidence).toHaveLength(3);
    expect(coach.evidenceIds).toHaveLength(4);
    expect(getEvidence(1, coach.evidenceIds).map(r => r.arenaId)).toEqual([6, 4, 2, 0].map(i => current[i].arenaId));
    expect(getEvidence(2, coach.evidenceIds)).toEqual([]);
    insertBattles([game(49, { result: 'incomplete', duration: 0 })]);
    const sparse = getSessionReview(1, { period: 'last' }, now);
    expect(sparse.insights![0]).toMatchObject({ title: 'Partial coverage', canTrain: false });
  });

  it('keeps session boundaries across midnight and local clock changes while day filters respect local dates', () => {
    for (const [month, day] of [[2, 29], [9, 25]]) {
      const start = new Date(2026, month, day).getTime();
      const end = new Date(2026, month, day + 1);
      const timestamp = new Date(start + 5 * MINUTE);
      insertBattles([battle(start - MINUTE), battle(start), battle(end.getTime() - 1), battle(end.getTime())]);
      expect(getSessionReview(1, { period: 'last' }, timestamp).count).toBe(2);
      expect(getSessionReview(1, { period: 1 }, timestamp).count).toBe(1);
      expect(getSessionReview(1, { period: 'all', day: month === 2 ? '2026-03-29' : '2026-10-25' }, end).count).toBe(2);
    }
  });

  it('withholds individual findings when only estimates or pending battles are available', () => {
    insertBattles([battle(midnight, { result: 'incomplete' }), battle(midnight + 1, { source: 'wg', statsEstimated: true })]);
    expect(getSessionReview(1, { period: 'last' }, now).insights).toBeUndefined();
  });

  it('orders before pagination, keeps missing ratings last and preserves a row anchor after a new scan', () => {
    insertBattles([
      battle(midnight, { tankId: 70209, damage: 4000 }), battle(midnight + 1, { tankId: 70209 }), battle(midnight + 2, { tankId: 99 }),
      battle(midnight + 3, { result: 'incomplete' }),
    ]);
    for (const sort of ['wn8', 'wnx', 'damage'] as const) {
      const review = getSessionReview(1, { period: 'all', limit: 1, sort }, now);
      expect(review.rows[0].damage).toBe(4000);
      const rows = getSessionReview(1, { period: 'all', sort, ascending: true }, now).rows;
      expect(rows.findIndex(row => row.result === 'incomplete')).toBe(sort === 'damage' ? 3 : 2);
      if (sort !== 'damage') expect(rows.slice(2).every(row => row[sort] == null)).toBe(true);
    }
    const query = { period: 'all', offset: 2, limit: 2 } as const;
    const first = getSessionReview(1, query, now);
    insertBattles([battle(midnight + 4)]);
    const next = getSessionReview(1, { ...query, anchorId: first.rows[0].id }, now);
    expect(next.offset).toBe(3);
    expect(next.rows).toEqual(first.rows);
  });

  it('dates corrected reports but leaves unchanged replays undated', () => {
    const first = battle(midnight, { source: 'replay' });
    insertBattles([first]);
    insertBattles([first]);
    expect(getBattleByArenaId(1, first.arenaId)?.updatedAt).toBeNull();
    const corrected = { ...first, damage: first.damage + 1 };
    insertBattles([corrected]);
    const timestamp = getBattleByArenaId(1, first.arenaId)?.updatedAt;
    expect(timestamp).toBeGreaterThan(0);
    expect(insertBattles([corrected])).toBe(0);
    expect(getBattleByArenaId(1, first.arenaId)?.updatedAt).toBe(timestamp);
  });

  it('retains the original row ID for a replay and for a late local report', () => {
    const a = battle(midnight, { arenaId: 'partial_a', result: 'incomplete' });
    const b = battle(midnight + 1, { arenaId: 'partial_b', result: 'incomplete' });
    insertBattles([a, b]);
    const [later, first] = getSessionReview(1, { period: 'all' }, now).rows;
    insertBattles([battle(midnight, { arenaId: '123' })]);
    expect(cleanupPartialBattles(1)).toBe(1);
    resolvePartialBattle(1, 'partial_b', battle(midnight + 1, { arenaId: '456', source: 'report' }));
    expect(getBattleByArenaId(1, '123')?.id).toBe(first.id);
    expect(getBattleByArenaId(1, '456')?.id).toBe(later.id);
    expect(getSessionReview(1, { period: 'all' }, now)).toMatchObject({ count: 2, reports: { battles: 2 } });
  });

  it('rejects invalid IPC windows, arbitrary sort expressions and oversized or negative pages', () => {
    for (const fields of [{ sort: '1; DROP' }, { day: '2026-02-29' }, { limit: 101 }, { offset: -1 }, { accountId: 3 }]) {
      expect(sessionQuerySchema.safeParse({ period: 1, ...fields }).success).toBe(false);
    }
    expect(sessionQuerySchema.parse({ period: 'last' })).toEqual({ period: 'last' });
  });
});

describe('cache ownership', () => {
  it('keeps historical reports separate and read-only across coaching and cache refreshes', async () => {
    registerHandlers(() => true);
    const db = getDb();
    const metadata = { model: 'legacy', generatedAt: 123 };
    const debrief = { ...metadata, summary: 'First player', tips: [], wentWell: [], wentWrong: [] };
    const report = {
      ...metadata, summary: 'First week', periodStartMs: 1, periodEndMs: 100, highlightBattle: null,
      oneThingToFix: 'Survive', commonMistakes: [], focusTanks: [], restTanks: [], mapsToAvoid: [], mapPlaybook: [],
    };
    const saveDebrief = db.prepare('INSERT INTO battle_debriefs VALUES (?, ?, ?, ?)');
    const saveReport = db.prepare('INSERT INTO weekly_reports VALUES (?, ?, ?, ?)');
    saveDebrief.run(1, 'a', JSON.stringify(debrief), 123);
    saveDebrief.run(2, 'a', JSON.stringify({ ...debrief, summary: 'Other player' }), 123);
    saveReport.run(1, '2025-W50', JSON.stringify(report), 123);
    saveReport.run(1, '2025-W51', JSON.stringify({ ...report, periodEndMs: 0 }), 456);
    saveReport.run(2, '2025-W52', JSON.stringify(report), 789);
    insertBattles([battle(Date.now() - MINUTE, { arenaId: 'a' })]);
    await handlers.get('battle:local-debrief')!(null, 'a');
    await handlers.get('coach:local-report')!(null);
    await handlers.get('cache:clear')!(null);
    expect(await handlers.get('battle:saved-debrief')!(null, 'a')).toEqual(debrief);
    expect(await handlers.get('coach:historical-report')!(null, '2025-W50')).toEqual(report);
    expect(await handlers.get('coach:historical-report')!(null, '2025-W51')).toBeNull();
    expect(await handlers.get('coach:historical-report')!(null, '2025-W52')).toBeNull();
    expect(await handlers.get('coach:report-history')!(null, 1)).toEqual([{ isoWeek: '2025-W51', createdAt: 456 }]);
    expect(db.prepare('SELECT count(*) AS n FROM weekly_reports').get()).toEqual({ n: 3 });
    expect(db.prepare('SELECT count(*) AS n FROM battle_debriefs').get()).toEqual({ n: 2 });
  });

  it('keeps valid tank advice even if old statistics need a refresh and drops malformed advice', async () => {
    registerHandlers(() => true);
    const player = { accountId: 1, region: 'EU' };
    const advice = { generatedAt: 123, summary: 'Watch', strengths: [], weaknesses: [], tips: ['Check cover'] };
    saveWgDataCache(1, [71, 72].map(tank_id => ({ tank_id, all: emptyStats })), {}, 'EU');
    saveTankDetails(71, { recommendations: advice }, player);
    saveTankDetails(72, { recommendations: { ...advice, tips: null } }, player);
    expect(await handlers.get('tanks:details')!(null, 71)).toMatchObject({ recommendations: advice });
    expect(await handlers.get('tanks:details')!(null, 72)).toMatchObject({ recommendations: null });
    await handlers.get('cache:clear')!(null);
    expect(getTankDetails(71, player)?.data).toMatchObject({ recommendations: advice });
  });

  it('uses the cached class for shooting even when a debrief or tank opens before the session', async () => {
    registerHandlers(() => true);
    saveWgDataCache(1, [], { 71: { tank_id: 71, tag: 'T', name: 'Tank', type: 'mediumTank' } }, 'EU');
    const b = battle(Date.now() - MINUTE, { shots: 10, hits: 8, pens: 5, lifeTime: 300 });
    insertBattles([b]);
    for (const [channel, id] of [['battle:local-debrief', b.arenaId], ['tanks:local-tips', 71]] as const) {
      clearMemCache();
      expect(await handlers.get(channel)!(null, id, 'pl')).toMatchObject({
        shooting: [{ kind: 'accuracy', count: 8, total: 10 }, { kind: 'penetration', count: 5, total: 8 }],
      });
      expect(getMemWgData()).toBeNull();
    }
  });

  it('hydrates vehicle lookups on a player cache hit and an independent offline session cold start', async () => {
    registerHandlers(() => true);
    const player = { accountId: 1, region: 'EU', username: 'One', statistics: emptyStats, wnx: 900 };
    savePlayerInfo(player);
    const vehicle = { tank_id: 71, tag: 'GB123_GSOR_1006', name: 'GSOR 1006', type: 'mediumTank', is_premium: true };
    saveWgDataCache(1, [], { 71: vehicle, 72: null });
    getDb().prepare('UPDATE wg_data_cache SET updated_at = 0').run();
    const tankKey = 'uk-GB123_GSOR_1006_v7';
    insertBattles([battle(Date.now() - MINUTE, { tankKey, tankId: undefined, tankName: 'Legacy' })]);
    expect(await handlers.get('player:info')!(null)).toMatchObject({ accountId: 1, wnx: undefined, wnxRatedBattles: 0 });
    expect(resolveTankId(tankKey, '')).toBe(71);
    expect(getMemWgData()).toBeNull();
    clearMemCache();
    const review = await handlers.get('session:review')!(null, { period: 'last' }) as SessionReview;
    expect(review.rows[0]).toMatchObject({ tankId: 71, tankType: 'mediumTank', tankIsPremium: true, wn8: expect.any(Number) });
    expect(review.reports.rated).toBe(1);
    expect(getMemWgData()).toBeNull();
    restoreVehicleLookups(2);
    expect(resolveTankId(tankKey, '')).toBeUndefined();
  });

  it('migrates valid advice without losing it when another account visits the same vehicle', () => {
    const player = { accountId: 1, region: 'EU' };
    saveTankDetails(71, { recommendations: 'other' }, { ...player, accountId: 2 });
    saveTankDetails(71, { recommendations: 'NA' }, { ...player, region: 'NA' });
    expect(getTankDetails(71, player)?.data).toEqual({ recommendations: 'persisted' });
    expect(getTankDetails(72, player)).toBeNull();
    expect(getDb().prepare('SELECT count(*) AS n FROM tank_details').get()).toEqual({ n: 4 });
    saveWgDataCache(1, [{ tank_id: 71 }], {});
    expect(getStats(1).tanks).toBe(1);
    expect(getStats(2).tanks).toBe(0);
  });

  it('rolls back a deletion if one of the dependent tables fails', () => {
    insertBattles([battle(midnight, { arenaId: '123' })]);
    getDb().exec(`DROP TABLE weekly_reports`);
    expect(() => clearBattles(1)).toThrow();
    expect(getBattleByArenaId(1, '123')).toBeTruthy();
  });
});
