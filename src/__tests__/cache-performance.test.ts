import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { clearKnownArenaIdsCache } from '../main/services/repos/battles-repo';

vi.mock('electron', () => ({ app: { getPath: () => ':memory:', isPackaged: false } }));
vi.mock('better-sqlite3', () => import('./sqlite'));

import {
  getKnownArenaIds,
  insertBattles,
  closeDb,
  invalidateKnownArenaIds,
  clearBattles,
} from '../main/services/cache';
import type { BattleRecord } from '../shared/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let _idCounter = 1;

function makeBattle(overrides: Partial<BattleRecord> = {}): BattleRecord {
  return {
    id: _idCounter++,
    accountId: 1000,
    arenaId: `arena-${_idCounter}`,
    playedAt: Date.now(),
    tankKey: 'germany-G123_E100',
    tankName: 'E 100',
    mapName: 'Prokhorovka',
    battleType: 'Standard',
    result: 'win',
    damage: 2000,
    assist: 300,
    kills: 2,
    shots: 10,
    hits: 8,
    pens: 7,
    spotted: 1,
    xp: 850,
    credits: 30000,
    survived: true,
    duration: 600,
    droppedCapture: 0,
    damageReceived: 800,
    damageBlocked: 400,
    repairCost: 1500,
    netCredits: 28500,
    markOfMastery: 2,
    marksOnGun: 0,
    lifeTime: 590,
    achievements: [],
    abandoned: false,
    statsEstimated: false,
    ...overrides,
  };
}

beforeEach(() => {
  _idCounter = 1;
});

afterEach(() => {
  closeDb();
  clearKnownArenaIdsCache();
});

// ---------------------------------------------------------------------------
// getKnownArenaIds — in-memory cache behavior
// ---------------------------------------------------------------------------

describe('getKnownArenaIds — in-memory cache', () => {
  it('should query the database on first call for an account', () => {
    const battle = makeBattle({ accountId: 5000, arenaId: 'arena-ABC' });
    insertBattles([battle]);

    const result = getKnownArenaIds(5000);

    expect(result).toBeInstanceOf(Set);
    expect(result.has('arena-ABC')).toBe(true);
  });

  it('should return the same cached Set on second call (same object reference)', () => {
    const battle1 = makeBattle({ accountId: 5001, arenaId: 'arena-1' });
    const battle2 = makeBattle({ accountId: 5001, arenaId: 'arena-2' });
    insertBattles([battle1, battle2]);

    // First call
    const result1 = getKnownArenaIds(5001);
    expect(result1.size).toBe(2);

    // Second call should return the exact same Set object (not re-queried)
    const result2 = getKnownArenaIds(5001);
    expect(result2).toBe(result1);  // Same object reference (proof of cache hit)
    expect(result2.size).toBe(2);
  });

  it('should maintain separate cache entries for different accounts', () => {
    const battleA = makeBattle({ accountId: 1000, arenaId: 'arena-A' });
    const battleB = makeBattle({ accountId: 2000, arenaId: 'arena-B' });
    insertBattles([battleA, battleB]);

    const resultA = getKnownArenaIds(1000);
    const resultB = getKnownArenaIds(2000);

    expect(resultA.has('arena-A')).toBe(true);
    expect(resultA.has('arena-B')).toBe(false);
    expect(resultB.has('arena-B')).toBe(true);
    expect(resultB.has('arena-A')).toBe(false);
  });

  it('should return an empty Set for an account with no battles', () => {
    const result = getKnownArenaIds(9999);

    expect(result).toBeInstanceOf(Set);
    expect(result.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// insertBattles — cache update behavior
// ---------------------------------------------------------------------------

describe('insertBattles — in-memory cache update', () => {
  it('should add inserted arena_ids to the existing in-memory cache', () => {
    const battle1 = makeBattle({ accountId: 6000, arenaId: 'arena-X' });
    insertBattles([battle1]);

    // Populate cache
    const cached = getKnownArenaIds(6000);
    expect(cached.has('arena-X')).toBe(true);
    expect(cached.size).toBe(1);

    // Insert a second battle with a different arena_id
    const battle2 = makeBattle({ accountId: 6000, arenaId: 'arena-Y' });
    insertBattles([battle2]);

    // Cache should now contain both arena IDs without a second DB query
    expect(cached.has('arena-X')).toBe(true);
    expect(cached.has('arena-Y')).toBe(true);
    expect(cached.size).toBe(2);
  });

  it('caches only persisted IDs after legacy corrections and duplicate partials', () => {
    const legacy = makeBattle({ arenaId: '1234567890123456800', source: 'replay' });
    insertBattles([legacy]);
    const cached = getKnownArenaIds(legacy.accountId);
    insertBattles([
      { ...legacy, arenaId: '1234567890123456789', damage: 3000 },
      { ...legacy, arenaId: 'partial_copy', result: 'incomplete' },
    ]);
    invalidateKnownArenaIds(legacy.accountId);
    expect(cached).toEqual(getKnownArenaIds(legacy.accountId));
    expect(cached).toEqual(new Set([legacy.arenaId]));
  });

  it('should not add duplicate arena_ids to the cache', () => {
    const battle1 = makeBattle({ accountId: 6001, arenaId: 'arena-DUP' });
    insertBattles([battle1]);

    const cached = getKnownArenaIds(6001);
    expect(cached.size).toBe(1);

    // Attempt to insert the same arena_id again (INSERT OR IGNORE)
    insertBattles([makeBattle({ accountId: 6001, arenaId: 'arena-DUP' })]);

    // Cache should remain unchanged
    expect(cached.size).toBe(1);
  });

  it('should update cache only for accounts that have a cached entry', () => {
    // Account 7000: no cache entry yet
    const battle1 = makeBattle({ accountId: 7000, arenaId: 'arena-1' });
    insertBattles([battle1]);

    // Account 7001: cache entry exists
    const battle2 = makeBattle({ accountId: 7001, arenaId: 'arena-2' });
    insertBattles([battle2]);
    const cached7001 = getKnownArenaIds(7001);
    expect(cached7001.size).toBe(1);

    // Insert a new battle for account 7000 (cache still not created)
    const battle3 = makeBattle({ accountId: 7000, arenaId: 'arena-3' });
    insertBattles([battle3]);

    // Cache for 7001 should be unchanged
    expect(cached7001.size).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// clearBattles — cache invalidation
// ---------------------------------------------------------------------------

describe('clearBattles — cache eviction', () => {
  it('should remove the cache entry for the cleared account', () => {
    const battle = makeBattle({ accountId: 8000, arenaId: 'arena-clear' });
    insertBattles([battle]);

    const cached = getKnownArenaIds(8000);
    expect(cached.size).toBe(1);

    clearBattles(8000);

    // Next call should return a new (empty) Set from the DB
    const newCached = getKnownArenaIds(8000);
    expect(newCached).not.toBe(cached);
    expect(newCached.size).toBe(0);
  });

  it('should not affect cache entries for other accounts', () => {
    const battle1 = makeBattle({ accountId: 8001, arenaId: 'arena-1' });
    const battle2 = makeBattle({ accountId: 8002, arenaId: 'arena-2' });
    insertBattles([battle1, battle2]);

    getKnownArenaIds(8001); // warm the cache for account 8001
    const cached2 = getKnownArenaIds(8002);

    clearBattles(8001);

    // Cache for 8002 should be unchanged
    expect(cached2.size).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// invalidateKnownArenaIds — forced refresh
// ---------------------------------------------------------------------------

describe('invalidateKnownArenaIds — forced refresh', () => {
  it('should force the next getKnownArenaIds call to re-query the database', () => {
    const battle1 = makeBattle({ accountId: 9000, arenaId: 'arena-1' });
    insertBattles([battle1]);

    const cached = getKnownArenaIds(9000);
    expect(cached.size).toBe(1);
    const cachedRef = cached;

    // Invalidate the cache
    invalidateKnownArenaIds(9000);

    // Insert a new battle
    insertBattles([makeBattle({ accountId: 9000, arenaId: 'arena-2' })]);

    // Call getKnownArenaIds again — should re-query from DB and get both arenas
    const fresh = getKnownArenaIds(9000);

    expect(fresh).not.toBe(cachedRef);  // Different object reference
    expect(fresh.size).toBe(2);  // Re-queried from DB, has both arenas
    expect(fresh.has('arena-1')).toBe(true);
    expect(fresh.has('arena-2')).toBe(true);
  });

  it('should not affect cache entries for other accounts', () => {
    const battle1 = makeBattle({ accountId: 9001, arenaId: 'arena-1' });
    const battle2 = makeBattle({ accountId: 9002, arenaId: 'arena-2' });
    insertBattles([battle1, battle2]);

    getKnownArenaIds(9001); // warm the cache for account 9001
    const cached2 = getKnownArenaIds(9002);

    invalidateKnownArenaIds(9001);

    // Cache for 9002 should be unchanged
    expect(cached2).toBe(getKnownArenaIds(9002));
  });
});
