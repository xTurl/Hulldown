import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BattleRecord, SessionReview } from '../shared/types';
import { DAY, MINUTE } from '../shared/utils/time';
import { sessionQuerySchema } from '../main/ipc/validators';
import { getSessionReview, getSessions } from '../main/services/session-review';
import { getSessionReport } from '../main/services/session-report';
import { getWn8Lab } from '../main/services/wn8-lab';
import { scanReplayDirectory } from '../main/services/replay-scan';
import { recoverSingleBattles, saveDossiers } from '../main/services/dossier';
import {
  getEconomyByDay, getRecentBattlesByTank, getReplayMapStats, getReplayTankContext, getReplayTankStats,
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
  const { DatabaseSync } = await import('node:sqlite');
  class MemoryDatabase extends DatabaseSync {
    constructor() {
      super(':memory:');
      this.exec(`
        CREATE TABLE tank_details (tank_id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
        INSERT INTO tank_details VALUES (71, '{"accountId":1,"region":"EU","details":{"recommendations":"persisted"}}', 123);
        INSERT INTO tank_details VALUES (72, 'broken', 123);
      `);
    }
    pragma(sql: string) { return this.prepare('PRAGMA ' + sql).get()?.user_version; }
    transaction<T extends unknown[], U>(operation: (...args: T) => U) {
      return (...args: T) => {
        this.exec('SAVEPOINT test_transaction');
        try {
          const value = operation(...args);
          this.exec('RELEASE test_transaction');
          return value;
        } catch (error) {
          this.exec('ROLLBACK TO test_transaction; RELEASE test_transaction');
          throw error;
        }
      };
    }
  }
  return { default: MemoryDatabase };
});

const expected = { tankId: 71, expDmg: 1000, expFrag: 1, expSpot: 1, expDef: .5, expWinRate: .5 };
// No network methods should be needed to enrich a local session.
vi.mock('../main/services/wargaming', () => ({}));
vi.mock('../main/services/wot-cache', () => ({
  readLocalCache: () => ({ reports: [], dossiers: [] }),
  matchReport: () => undefined,
}));
beforeEach(async () => {
  clearMemCache();
  saveExpectedValues(new Map([
    [71, expected], [73, { ...expected, tankId: 73, expDmg: 2200, expSpot: .8, expWinRate: .52 }],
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
      const blocks: unknown[] = [setup];
      if (xp !== undefined) blocks.push({ arenaUniqueID: minute, personal: { 71: stats }, common: { winnerTeam: 1 } });
      const header = Buffer.alloc(8);
      header.writeUInt32LE(blocks.length, 4);
      const data = blocks.flatMap(block => {
        const content = Buffer.from(JSON.stringify(block));
        const length = Buffer.alloc(4);
        length.writeUInt32LE(content.length);
        return [length, content];
      });
      writeFileSync(join(replaysDir, filename + '.wotreplay'), Buffer.concat([header, ...data]));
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
    registerHandlers();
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
    expect(await call('replays:count')).toBe(1);
    expect(await call('coach:evidence', 'na')).toEqual([]);
    expect(await call('coach:evidence', [getBattleByArenaId(1, 'na')!.id])).toEqual([]);
    expect(getSessionReview(1, { period: 'last' }, new Date(), 'NA').combined.totalDamage).toBe(9100);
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

  it('splits only after 30 minutes and uses the actual end, before applying vehicle filters', () => {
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
    expect(vehicle).toMatchObject({ total: 1, startedAt: start, endedAt: start + 62 * MINUTE });
    expect(vehicle.tanks).toHaveLength(2);
    const previous = getSessionReview(1, { period: 'last', sessionStart: sessions[1].startedAt }, now);
    expect(previous.rows.map(r => r.playedAt)).toEqual([midnight - MINUTE]);
    expect(getSessions(1, 1, now.getTime())).toHaveLength(1);
    expect(getSessions(2, 1, now.getTime())[0].total).toBe(1);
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
    expect(getEconomyByDay(1, 1)).toEqual([
      { day: '2026-03-29', battles: 3, wins: 2, netCredits: 13500, grossCredits: 15000, totalRepairs: 600 },
    ]);
    expect(getReplayMapStats(1, DAY)[0]).toMatchObject({ mapName: 'Mines', battles: 2, draws: 1, losses: 0 });
    expect(getReplayTankStats(1, DAY, () => expected, () => undefined)[0]).toMatchObject({
      reports: 2, battles: 2, tankId: 71, wins: 1, losses: 0, draws: 1, hasExpectedValues: true,
    });
    expect(getReplayTankContext(1, 'WG Name', 30 * DAY, 'key')?.mapStats).toMatchObject([{ mapName: 'Mines', battles: 3 }]);
    const day = getSessionReview(1, { period: 'all', day: '2026-03-29', mapName: 'Mines', reportsOnly: true }, now);
    expect(day).toMatchObject({ count: 2, total: 4, reports: { battles: 2, totalNetCredits: 9000 }, combined: { battles: 3 } });
  });
});

describe('training and history', () => {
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
      battle(midnight, { damage: 4000 }), battle(midnight + 1), battle(midnight + 2, { tankId: 99 }),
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
    registerHandlers();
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
    registerHandlers();
    const player = { accountId: 1, region: 'EU' };
    const advice = { generatedAt: 123, summary: 'Watch', strengths: [], weaknesses: [], tips: ['Check cover'] };
    saveWgDataCache(1, [71, 72].map(tank_id => ({ tank_id, all: { battles: 0, wins: 0 } })), {});
    saveTankDetails(71, { recommendations: advice }, player);
    saveTankDetails(72, { recommendations: { ...advice, tips: null } }, player);
    expect(await handlers.get('tanks:details')!(null, 71)).toMatchObject({ recommendations: advice });
    expect(await handlers.get('tanks:details')!(null, 72)).toMatchObject({ recommendations: null });
    await handlers.get('cache:clear')!(null);
    expect(getTankDetails(71, player)?.data).toMatchObject({ recommendations: advice });
  });

  it('hydrates vehicle lookups on a player cache hit and an independent offline session cold start', async () => {
    registerHandlers();
    const player = { accountId: 1, wnx: 900 };
    savePlayerInfo(player);
    const vehicle = { tank_id: 71, tag: 'GB123_GSOR_1006', name: 'GSOR 1006', type: 'mediumTank', is_premium: true };
    saveWgDataCache(1, [], { 71: vehicle, 72: null });
    getDb().prepare('UPDATE wg_data_cache SET updated_at = 0').run();
    const tankKey = 'uk-GB123_GSOR_1006_v7';
    insertBattles([battle(Date.now() - MINUTE, { tankKey, tankId: undefined, tankName: 'Legacy' })]);
    expect(await handlers.get('player:info')!(null)).toEqual(player);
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
