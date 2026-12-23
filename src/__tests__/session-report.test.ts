import { describe, expect, it, vi } from 'vitest';
import type { BattleRecord } from '../shared/types';
import type { Dossier } from '../main/services/wot-cache';
import { dossierGaps, sumBattles } from '../main/services/dossier';
import { sessionFigures, getSessionReport } from '../main/services/session-report';
import { getBattlesInWindow, getBattlesForTankKey } from '../main/services/repos/battles-repo';
import { getDb } from '../main/services/db';
import { calculateWn8 } from '../shared/utils/wn8';

vi.mock('../main/services/db', () => ({ getDb: vi.fn() }));
vi.mock('../main/services/repos/battles-repo', () => ({ getBattlesInWindow: vi.fn(), getBattlesForTankKey: vi.fn() }));
vi.mock('../main/services/wg-data', () => ({ expForTank: () => undefined, resolveTankId: () => 10 }));

const before: Dossier = {
  capturedAt: 100, tankId: 10, battles: 10, wins: 5, losses: 5, draws: 0, survivedBattles: 2,
  damageDealt: 10000, frags: 5, spotted: 10, droppedCapturePoints: 0, xp: 1000, assistedDamage: 0,
};
const after: Dossier = { ...before, capturedAt: 400, battles: 13, wins: 6, losses: 7, damageDealt: 15500, frags: 8 };
const win = { bonusType: 1, arenaId: 'win', tankKey: 'key', tankName: 'Tank', tankId: 10, playedAt: 200,
  result: 'win', netCredits: 600, damage: 3000, kills: 1, spotted: 0, droppedCapture: 0, assist: 0, survived: false } as BattleRecord;
const a = { ...win, playedAt: 210, arenaId: 'a', result: 'incomplete', tankId: undefined } as BattleRecord;
const b = { ...a, playedAt: 320, arenaId: 'b' };

describe('local battle coverage', () => {
  it('keeps multiple unknown battles together and subtracts known contributions exactly once', () => {
    const gaps = dossierGaps([win, a, b], [before, after]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].pending).toEqual([a,b]);
    expect(gaps[0].stats).toMatchObject({ damage: 2500, kills: 2, losses: 2, battles: 2, wins: 0 });
  });
  it('isolates single unknowns across consecutive snapshots and ignores other game modes', () => {
    const middle = { ...after, capturedAt: 290, battles: 12, losses: 6, damageDealt: 14000, frags: 7 };
    const gaps = dossierGaps([win, a, b, { ...a, bonusType: 27 }], [before, middle, after]);
    expect(gaps.map(g => [g.pending[0].arenaId, g.stats.damage])).toEqual([['a', 1000], ['b', 1500]]);
  });
  it('rejects stale snapshots, negative deltas, missing replay files and inconsistent outcomes', () => {
    for (const patch of [{ capturedAt: 250 }, { battles: 14 }, { frags: 3 }, { wins: 5 }, { survivedBattles: 6 }]) {
      expect(dossierGaps([win, a, b], [before, { ...after, ...patch }])).toEqual([]);
    }
    expect(dossierGaps([win,a], [before,after])).toEqual([]);
  });
  it('counts gaps only if all their unresolved battles fall within the selection', () => {
    const all = vi.fn(() => [before,after].map(s => ({ counters: JSON.stringify(s) })));
    vi.mocked(getDb).mockReturnValue({ prepare: () => ({ all }) } as any);
    vi.mocked(getBattlesForTankKey).mockReturnValue([win, a, b]);
    vi.mocked(getBattlesInWindow).mockReturnValueOnce([b]).mockReturnValueOnce([win, a, b]);
    expect(getSessionReport(7, 1)?.combined.battles).toBe(0);
    const r = getSessionReport(7, 3)!;
    expect(r.reports.battles).toBe(1);
    expect(r.combined).toMatchObject({ battles: 3, totalDamage: 5500, totalNetCredits: 600, wn8: null });
    expect(all).toHaveBeenCalledWith(7,10);
  });
});

describe('session ratings', () => {
  const expected = { expDmg: 2000, expFrag: 1, expSpot: 1, expDef: .5, expWinRate: .5 };
  it('combines expected totals before applying the nonlinear WN8 formula', () => {
    const first = sumBattles([win,win]), second = sumBattles([{ ...win, damage: 0, result: 'loss' }]);
    const stats = sessionFigures([{ totals: first, expected }, { totals: second, expected: { ...expected, expDmg: 500 } }], 0);
    expect(stats.wn8).toBe(calculateWn8({ battles: 3, damage_dealt: 6000, frags: 3, spotted: 0, dropped_capture_points: 0, wins: 2 },
      { ...expected, expDmg: 1500 }));
  });
  it('distinguishes a genuine zero from missing XVM data', () => {
    const totals = sumBattles([{ ...win, damage: 0, kills: 0, result: 'loss' }]);
    expect(sessionFigures([{ totals }], 0).wn8).toBeNull();
    expect(sessionFigures([{ totals, expected }, { totals }], 0)).toMatchObject({ battles: 2, rated: 1, wn8: 0 });
  });
});
