import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '../main/services/db';
import { drillHistory, previewDrill, training } from '../main/services/drills';
import { getEvidence, insertBattles, getBattleByArenaId } from '../main/services/repos/battles-repo';
import { registerHandlers } from '../main/ipc/handlers';
import { clearMemCache } from '../main/services/wg-data';
import { getSessionReview } from '../main/services/session-review';
import { recommendation } from '../renderer/utils/drill';
import { summarizeAttempts } from '../shared/utils/training';
import { DAY, MINUTE } from '../shared/utils/time';
import type { BattleRecord } from '../shared/types';
import type { Goal } from '../shared/types/drill';

const owner = { accountId: 1, region: 'EU' };
const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { getPath: () => ':memory:', isPackaged: false },
  ipcMain: { handle: handlers.set.bind(handlers) },
}));
vi.mock('../main/services/config', () => ({ getConfig: () => owner }));
vi.mock('better-sqlite3', () => import('./sqlite'));

const goal: Goal = {
  key: 'tank',
  name: 'E 50 M',
  title: 'Opening',
  instruction: 'Choose cover.',
  target: 120,
  kind: 'opening',
};
const now = new Date(2026, 2, 29, 0, 2).getTime();
function battle(id: number, patch: Partial<BattleRecord> = {}): BattleRecord {
  return {
    id: 0,
    accountId: 1,
    arenaId: String(id),
    playedAt: now + id * 7 * MINUTE,
    tankId: 71,
    tankKey: 'tank',
    tankName: 'E 50 M',
    bonusType: 1,
    battleType: 'Standard',
    mapName: 'Mines',
    result: 'win',
    damage: 2120,
    kills: 1,
    assist: 510,
    duration: 300,
    lifeTime: 210,
    shots: 12,
    hits: 10,
    pens: 7,
    spotted: 1,
    xp: 1000,
    credits: 5000,
    survived: false,
    droppedCapture: 0,
    damageReceived: 0,
    damageBlocked: 0,
    repairCost: 200,
    netCredits: 4500,
    markOfMastery: 0,
    marksOnGun: 0,
    achievements: [],
    abandoned: false,
    statsEstimated: false,
    source: 'replay',
    ...patch,
  };
}
const status = () => training(owner, { type: 'status' }, now + DAY);
const start = () => training(owner, { type: 'start', goal, reference: previewDrill(owner, goal, now) }, now);
beforeEach(() => {
  clearMemCache();
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('Coach must stay offline');
    }),
  );
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  closeDb();
});

describe('five-battle history', () => {
  it('skips corrupt sets in both history and comparisons without changing the saved attempts', () => {
    start();
    insertBattles([1, 2, 3, 4, 5].map(i => battle(i)));
    const done = status()!;
    const db = getDb();
    const copy = db.prepare(`INSERT INTO training_drills(account_id, region, since, goal, baseline, active, finished, attempts)
      SELECT account_id, region, since, ?, baseline, 0, finished, ? FROM training_drills WHERE id=?`);
    const attempts = JSON.stringify(done.battles);
    for (const bad of ['{', 'null', '[null]', JSON.stringify([null, ...done.battles.slice(1)]),
      JSON.stringify(done.battles.map(b => ({ ...b, damage: null })))]) {
      copy.run(JSON.stringify(goal), bad, done.id);
      copy.run(bad, attempts, done.id);
    }
    db.prepare(`UPDATE training_drills SET baseline='{"count":null}' WHERE id=?`).run(done.id);
    expect(drillHistory(owner, 0)).toEqual({ runs: [done], more: false });
    expect(drillHistory(owner, 1).runs).toEqual([]);
    expect(previewDrill(owner, goal, now + DAY)?.previous?.finished).toBe(battle(5).playedAt);
    expect(db.prepare('SELECT count(*) AS n FROM training_drills').get()).toMatchObject({ n: 11 });
  });
  it('leaves a corrupt pin untouched on status and allows a new drill', () => {
    const old = start()!;
    getDb().prepare("UPDATE training_drills SET goal='null' WHERE id=?").run(old.id);
    expect(status()).toBeNull();
    expect(start()!.id).not.toBe(old.id);
  });

  it('does not let a combined result consume a drill slot or enter its starting sample', () => {
    insertBattles([battle(-1, { vehicleCount: 2 }), battle(-2)]);
    expect(start()!.reference?.count).toBe(1);
    insertBattles([battle(1, { vehicleCount: 2 }), battle(2), battle(3), battle(4), battle(5)]);
    expect(status()?.finished).toBeNull();
    insertBattles([battle(6, { source: 'report' })]);
    expect(status()?.battles.map(b => b.arenaId)).toEqual(['2', '3', '4', '5', '6']);
  });

  it('takes an E 50 M finding across midnight to a measured 4/5 with the original benchmark', () => {
    insertBattles(
      Array.from({ length: 30 }, (_, i) =>
        battle(-100 - i, { playedAt: now - (i + 2) * DAY, damage: 2470, lifeTime: i < 3 ? 90 : 230 }),
      ),
    );
    insertBattles(
      Array.from({ length: 8 }, (_, i) =>
        battle(-i - 1, { damage: 1820, assist: 450, lifeTime: i < 4 ? 86 : 239 }),
      ),
    );
    const review = getSessionReview(1, { period: 'last', limit: 1 }, new Date(now));
    const pick = recommendation(review)!;
    expect(pick.goal).toMatchObject({ kind: 'opening', key: 'tank', target: 120 });
    expect(pick.reason).toMatch(/4 of 8.*3 of 30.*1,820.*2,470/);
    const evidence = getEvidence(1, pick.insight!.evidenceIds);
    expect(evidence).toHaveLength(4);
    expect(evidence.every((b) => b.lifeTime === 86)).toBe(true);
    const pin = start()!;
    expect(pin.reference).toMatchObject({ count: 8, met: 4, damage: 1820, assist: 450 });
    insertBattles([battle(1), battle(2), battle(3, { lifeTime: 90 }), battle(4), battle(5, { source: 'report' })]);
    const done = status()!;
    expect(done.reference).toEqual(pin.reference);
    expect(summarizeAttempts(done.battles, done.goal)).toMatchObject({
      count: 5,
      met: 4,
      damage: 2120,
      assist: 510,
    });
    expect(drillHistory(owner, 0).runs).toEqual([done]);
    expect(previewDrill(owner, goal, now + 2 * DAY)?.previous).toMatchObject({ met: 4, known: 5 });
    expect(previewDrill({ ...owner, region: 'NA' }, goal, now + 2 * DAY)?.previous).toBeUndefined();
    expect(drillHistory({ ...owner, region: 'NA' }, 0).runs).toEqual([]);
    expect(drillHistory({ ...owner, accountId: 2 }, 0).runs).toEqual([]);
    training(owner, { type: 'clear', confirmed: { id: done.id, attempts: 5 } });
    expect(status()).toBeNull();
    expect(drillHistory(owner, 0).runs).toEqual([done]);
  });

  it('requires the exact in-progress set and count for ending or replacing a drill', () => {
    const { id } = start()!;
    insertBattles([battle(1), battle(2), battle(3), battle(4)]);
    const confirmed = { id, attempts: 4 };
    const replace = { type: 'start', goal, reference: previewDrill(owner, goal, now + DAY) } as const;
    expect(() => training(owner, replace, now + DAY)).toThrow('changed');
    for (const stale of [{ id, attempts: 3 }, { id: id + 1, attempts: 4 }]) {
      expect(() => training(owner, { type: 'clear', confirmed: stale }, now + DAY)).toThrow('changed');
      expect(() => training(owner, { ...replace, confirmed: stale }, now + DAY)).toThrow('changed');
    }
    expect(status()?.battles).toHaveLength(4);
    const next = training(owner, { ...replace, confirmed }, now + DAY)!;
    expect(next.id).not.toBe(id);
    expect(next.battles).toHaveLength(0);
    expect(() => training(owner, { type: 'clear', confirmed }, now + DAY)).toThrow('changed');
    expect(training(owner, { type: 'clear', confirmed: { id: next.id, attempts: 0 } }, now + DAY)).toBeNull();
    expect(drillHistory(owner, 0).runs).toEqual([]);
    expect(getSessionReview(1, { period: 'last' }, new Date(now + DAY)).count).toBe(4);
  });

  it('commits the fifth report even when an end request arrives before the next status refresh', () => {
    const { id } = start()!;
    insertBattles([battle(1), battle(2), battle(3), battle(4), battle(5)]);
    expect(() => training(owner, { type: 'clear', confirmed: { id, attempts: 4 } }, now + DAY)).toThrow('changed');
    expect(drillHistory(owner, 0).runs[0]?.battles).toHaveLength(5);
    expect(status()?.id).toBe(id);
  });

  it('uses the last attempt and all Random starts to retire a finished pin, even on the same day', () => {
    start();
    insertBattles([battle(1), battle(2), battle(3), battle(4), battle(5)]);
    const done = status()!;
    insertBattles([battle(6, { playedAt: now + 65 * MINUTE }), battle(7, { bonusType: 3, playedAt: now + 5 * 3600000 })]);
    expect(status()).toEqual(done);
    insertBattles([battle(8, { playedAt: now + 96 * MINUTE, result: 'incomplete', tankKey: 'other' })]);
    expect(status()).toBeNull();
    expect(drillHistory(owner, 0).runs).toEqual([done]);
  });

  it('does not retire a result at midnight inside a continuous session', () => {
    const since = now - 60 * MINUTE;
    training(owner, { type: 'start', goal, reference: null }, since);
    insertBattles([battle(-5), battle(-4), battle(-3), battle(-2), battle(-1)]);
    const done = training(owner, { type: 'status' }, now - 3 * MINUTE);
    insertBattles([battle(1)]);
    expect(status()).toEqual(done);
  });

  it('keeps an unfinished pin over a break and announces a late earlier finish only once', () => {
    start();
    insertBattles([battle(1), battle(2), battle(3), battle(4), battle(8, { tankKey: 'other', playedAt: now + DAY })]);
    expect(status()?.battles).toHaveLength(4);
    insertBattles([battle(5)]);
    expect(status()).toMatchObject({ archived: true, finished: now + DAY });
    expect(status()).toBeNull();
    expect(drillHistory(owner, 0).runs[0].battles.at(-1)?.arenaId).toBe('5');
    expect(previewDrill(owner, goal, now + 2 * DAY)?.previous?.finished).toBe(battle(5).playedAt);
  });

  it('does not re-import a legacy pin after immediate archival or explicit dismissal', () => {
    const legacy = { type: 'status', legacy: { ...goal, since: now + 1 } } as const;
    insertBattles([battle(1), battle(2), battle(3), battle(4), battle(5), battle(6, { playedAt: now + DAY })]);
    expect(training(owner, legacy, now + DAY)).toMatchObject({ archived: true });
    expect(training(owner, legacy, now + DAY)).toBeNull();
    expect(drillHistory(owner, 0).runs).toHaveLength(1);
    const second = { ...owner, accountId: 2 };
    const pin = training(second, legacy, now + DAY)!;
    training(second, { type: 'clear', confirmed: { id: pin.id, attempts: 0 } }, now + DAY);
    expect(training(second, legacy, now + DAY)).toBeNull();
  });

  it('isolates starting points, attempts and session changes for the same ID in two regions', () => {
    const other = { ...owner, region: 'NA' };
    const eu = (id: number) => ({ ...battle(id), region: owner.region });
    const na = (id: number) => ({ ...battle(id), region: other.region });
    insertBattles([eu(-1)]);
    expect(previewDrill(other, goal, now)).toBeNull();
    start();
    training(other, { type: 'start', goal, reference: null }, now);
    insertBattles([eu(1), eu(2), eu(3), eu(4), eu(5), na(15)]);
    expect(status()?.battles).toHaveLength(5);
    expect(training(other, { type: 'status' }, now + DAY)?.battles.map(b => b.arenaId)).toEqual(['15']);
    expect(drillHistory(other, 0).runs).toHaveLength(0);
    expect(previewDrill(other, goal, now + DAY)).toMatchObject({ count: 1 });
    expect(insertBattles([{ ...na(1), damage: 1 }])).toBe(0);
    expect(getBattleByArenaId(1, '1')?.damage).toBe(eu(1).damage);
  });

  it('reconciles delayed results and corrections until completion, then freezes the entire snapshot', () => {
    start();
    insertBattles([
      battle(0),
      battle(1, { accountId: 2 }),
      battle(1, { tankKey: 'other' }),
      battle(2, { result: 'incomplete', source: undefined }),
      battle(3, { statsEstimated: true, source: 'wg' }),
      battle(4, { bonusType: 3 }),
      battle(5),
      battle(6),
      battle(7),
      battle(8),
    ]);
    expect(status()!.battles.map((b) => b.arenaId)).toEqual(['5', '6', '7', '8']);
    const anchor = getBattleByArenaId(1, '5')!.id;
    expect(insertBattles([battle(5)])).toBe(0);
    expect(insertBattles([battle(5, { lifeTime: 80 })])).toBe(1);
    expect(status()!.battles[0]).toMatchObject({ id: anchor, lifeTime: 80 });
    insertBattles([battle(3)]);
    const done = status()!;
    expect(done.battles.map((b) => b.arenaId)).toEqual(['3', '5', '6', '7', '8']);
    insertBattles([battle(2), battle(5, { lifeTime: 140 })]);
    expect(status()).toEqual(done);
    expect(getEvidence(1, [anchor])[0].lifeTime).toBe(140);
    expect(getEvidence(2, [anchor])).toEqual([]);
    expect(drillHistory(owner, 0).runs).toEqual([done]);
  });

  it('keeps a Standard opening and its starting point separate from Encounter battles', () => {
    const standard = { ...goal, mode: 'Standard' };
    insertBattles([battle(-2), battle(-1, { battleType: 'Encounter' })]);
    const reference = previewDrill(owner, standard, now);
    expect(reference).toMatchObject({ count: 1, basis: 'session' });
    training(owner, { type: 'start', goal: standard, reference }, now);
    insertBattles([battle(1, { battleType: 'Encounter' }), battle(2)]);
    expect(status()?.battles.map((b) => b.arenaId)).toEqual(['2']);
  });

  it('updates legacy rounded arena IDs in place and preserves archived references', () => {
    const arenaId = '1800222333444555666';
    const old = String(Number(arenaId));
    expect(old).not.toEqual(arenaId);
    insertBattles([battle(1, { arenaId: old, damage: 0 })]);
    const id = getBattleByArenaId(1, old)!.id;
    expect(insertBattles([battle(1, { arenaId, damage: 1450 })])).toBe(1);
    expect(getBattleByArenaId(1, old)).toMatchObject({ damage: 1450, id });
    expect(getBattleByArenaId(1, arenaId)).toBeNull();
  });

  it('imports an old pin idempotently and rejects a stale replacement without losing progress', () => {
    insertBattles([battle(-1), battle(1)]);
    const legacy = { ...goal, since: now + 1 };
    const pin = training(owner, { type: 'status', legacy }, now + DAY)!;
    expect(training(owner, { type: 'status', legacy }, now + DAY)).toEqual(pin);
    expect(pin.reference?.count).toBe(1);
    expect(pin.battles).toHaveLength(1);
    expect(() => training(owner, { type: 'start', goal, reference: null }, now + DAY)).toThrow('reports changed');
    expect(status()).toEqual(pin);
  });

  it('validates owner, score thresholds and pagination on the live IPC handlers without XVM', async () => {
    registerHandlers(() => true);
    const invoke = (name: string, ...args: unknown[]) => handlers.get(name)!(null, ...args);
    insertBattles([battle(1)]);
    await expect(invoke('session:review', { period: 'all' })).resolves.toMatchObject({ expectedAt: null });
    await expect(invoke('coach:wn8-lab', 'last')).resolves.toMatchObject({ updatedAt: null });
    await expect(invoke('training:current', 'EU:1', { type: 'status' })).resolves.toBeNull();
    const oldAssist = { ...goal, kind: 'assist', target: 0 };
    await expect(
      invoke('training:current', 'EU:1', { type: 'status', legacy: { ...oldAssist, since: now } }),
    ).resolves.toMatchObject({ goal: oldAssist, since: now });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(invoke('training:current', 'EU:1', { type: 'clear' })).rejects.toThrow();
    await expect(invoke('training:current', 'EU:1', { type: 'clear', confirmed: { id: 1, attempts: 6 } })).rejects.toThrow();
    await expect(invoke('training:preview', oldAssist)).rejects.toThrow();
    await expect(invoke('training:current', 'NA:1', { type: 'clear' })).rejects.toThrow('active player');
    await expect(invoke('training:preview', { ...goal, target: 200 })).rejects.toThrow();
    await expect(invoke('training:preview', { ...goal, kind: 'accuracy', target: 101 })).rejects.toThrow();
    await expect(invoke('training:history', -1)).rejects.toThrow();
    await expect(invoke('coach:evidence', Array(31).fill(1))).rejects.toThrow();
    await expect(invoke('coach:wn8-lab', 'all')).rejects.toThrow();
    vi.restoreAllMocks();
  });
});
