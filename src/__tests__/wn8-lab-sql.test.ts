import { afterEach, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '../main/services/db';
import { saveExpectedValues } from '../main/services/cache';
import { getWn8Lab } from '../main/services/wn8-lab';
import { MINUTE } from '../shared/utils/time';
import { preparePlan } from '../shared/utils/wn8-lab';

vi.mock('electron', () => ({ app: { getPath: () => ':memory:', isPackaged: false } }));
vi.mock('better-sqlite3', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  return {
    default: class extends DatabaseSync {
      constructor() { super(':memory:'); }
      pragma(sql: string) { return this.prepare('PRAGMA ' + sql).get()?.user_version; }
      transaction<T>(fn: () => T) { return fn; }
    },
  };
});
vi.mock('../main/services/wargaming', () => ({}));
afterEach(() => closeDb());

it('builds a complete Random Battle sample locally with no network, then reuses a stale XVM snapshot', () => {
  const now = new Date(2026, 2, 30, 0, 10);
  expect(getWn8Lab(1, 'last', now)).toEqual({ updatedAt: null, tanks: [] });
  const put = getDb().prepare(`
    INSERT OR IGNORE INTO battles (
      account_id, arena_id, played_at, bonus_type, tank_id, tank_key, tank_name, map_name,
      battle_type, result, stats_estimated, source, damage, kills, spotted, dropped_capture, assist
    ) VALUES (?, ?, ?, ?, ?, ?, 'Tank', 'Map', 'Standard', ?, ?, ?, 1500, 1, 2, 3, 500)
  `);
  const start = now.getTime() - 15 * MINUTE;
  for (let i = 0; i < 101; ++i) put.run(1, String(i), start + i, 1, 1, 'tank', 'win', 0, 'replay');
  put.run(1, '0', start, 1, 1, 'tank', 'win', 0, 'replay');
  put.run(1, 'garage', start, 1, 1, 'tank', 'draw', 0, 'report');
  put.run(1, 'estimate', start, 1, 1, 'tank', 'win', 1, 'wg');
  put.run(1, 'counter', start, 1, 1, 'tank', 'win', 0, 'dossier');
  put.run(1, 'pending', start, 1, 1, 'tank', 'incomplete', 0, null);
  put.run(1, 'unrated', start, 1, 2, 'new', 'loss', 0, null);
  put.run(2, 'other', start, 1, 1, 'tank', 'win', 0, null);
  put.run(1, 'mode', start, 2, 1, 'tank', 'win', 0, null);
  put.run(1, 'old', start - 31 * MINUTE, 1, 1, 'tank', 'win', 0, null);
  const offline = getWn8Lab(1, 'last', now);
  expect(preparePlan(offline.tanks, 'tank', false, 5)).toBeNull();

  const expected = { tankId: 1, expDmg: 1000, expFrag: 1, expSpot: 1, expDef: 0.5, expWinRate: 0.5 };
  saveExpectedValues(new Map([[1, expected], [2, { ...expected, tankId: 2, expDef: 0 }]]), 123);
  const lab = getWn8Lab(1, 'last', now);
  expect(lab.updatedAt).toBe(123);
  expect(lab.tanks).toHaveLength(2);
  expect(lab.tanks[0]).toMatchObject({
    key: 'tank', total: 105, expected,
    totals: { battles: 102, wins: 101, damage: 153000, kills: 102, spotted: 204, dropped: 306, assist: 51000 },
  });
  expect(lab.tanks[1].expected).toBeUndefined();
  expect(preparePlan(lab.tanks, 'tank', true, 5)).toMatchObject({ rated: 102, full: 103, total: 106 });
  expect(getWn8Lab(1, 7, now).tanks[0].totals.battles).toBe(103);
  expect(getWn8Lab(2, 30, now).tanks[0].totals.battles).toBe(1);
});
