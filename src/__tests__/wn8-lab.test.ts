import { describe, expect, it } from 'vitest';
import type { Wn8TankSample } from '../shared/types/wn8-lab';
import { aggregateRatings, calculateWn8 } from '../shared/utils/wn8';
import { canSimulate, preparePlan, simulate } from '../shared/utils/wn8-lab';
import { parseLabAverage, ratingHint, wn8Label } from '../renderer/utils/format';

const expected = { expDmg: 1000, expFrag: 1, expSpot: 1, expDef: 0.5, expWinRate: 0.5 };
const sample: Wn8TankSample = {
  key: 'a', name: 'Tank A', total: 14, expected,
  totals: { battles: 10, wins: 5, damage: 10000, assist: 4300, kills: 10, spotted: 10, dropped: 5 },
};
const light: Wn8TankSample = {
  key: 'b', name: 'Tank B', total: 5,
  expected: { ...expected, expDmg: 500, expSpot: 2 },
  totals: { battles: 5, wins: 1, damage: 3500, assist: 2500, kills: 2, spotted: 15, dropped: 4 },
};

describe('classic WN8 scenarios', () => {
  it('keeps scores numeric and explains counter estimates in the rating hint', () => {
    expect(wn8Label(527)).toBe('527');
    expect(wn8Label(0)).toBe('0');
    expect(wn8Label(null)).toBe('—');
    expect(ratingHint('WN8', false)).toBeUndefined();
    expect(ratingHint('WN8', true)).toContain('WN8 includes results estimated from counters');
    expect(ratingHint('WNX', true, true)).toMatch(/WNX includes results estimated from counters.*Tomato.gg/);
    expect(ratingHint('WNX', false, true)).not.toContain('estimated');
  });

  it('accepts both decimal separators, preserving zero and rejecting malformed averages', () => {
    expect(parseLabAverage('3361,33')).toBe(3361.33);
    expect(parseLabAverage('3361.33')).toBe(3361.33);
    expect(parseLabAverage('0,0')).toBe(0);
    for (const invalid of ['', ' ', '1,2.3', '1,000', '-5', '20e2']) expect(parseLabAverage(invalid)).toBeNaN();
  });

  it('rejects missing and malformed expectations rather than using the fallback', () => {
    for (const exp of [undefined, { ...expected, expWinRate: 50 }, { ...expected, expSpot: NaN },
      { ...expected, expDef: 0 }, { ...expected, expFrag: -1 }, { ...expected, expDmg: Infinity }]) {
      const bad = { ...sample, expected: exp };
      expect(canSimulate(bad)).toBe(false);
      expect(preparePlan([light, bad], 'a', true, 5)).toBeNull();
      expect(preparePlan([light, bad], 'b', true, 5)).toMatchObject({ rated: 5, full: 15, total: 19 });
    }
    expect(preparePlan([{ ...sample, totals: { ...sample.totals, battles: 0 } }], 'a', false, 5)).toBeNull();
  });

  it('changes only the selected vehicle in the past, with no direct assist effect', () => {
    const plan = preparePlan([sample, light], 'a', false, 0)!;
    expect(plan.current).toBe(1565);
    expect(plan.score(plan.defaults)).toBe(1565);
    const projected = simulate(plan, { ...plan.defaults, damage: 1300 }, 2500)!;
    // 1565 + 1190 * 0.30 / 0.78 with frags, spots, defence and wins all at expectations.
    expect(projected.projected).toBe(2023);
    const mixed = preparePlan([sample, light], 'a', true, 0)!;
    expect(mixed.score(mixed.defaults)).toBe(mixed.current);
    const manual = calculateWn8({
      battles: 15, wins: 6, damage_dealt: 16500, frags: 12, spotted: 25, dropped_capture_points: 9,
    }, { ...expected, expDmg: 12500 / 15, expSpot: 20 / 15 });
    expect(mixed.score({ ...mixed.defaults, damage: 1300 })).toBe(manual);
    expect(manual).not.toBe(Math.round((2023 * 10 + aggregateRatings([light]).wn8! * 5) / 15));
  });

  it('appends actual and expected totals, including integer wins', () => {
    const plan = preparePlan([sample, light], 'a', true, 5)!;
    expect(plan.defaults.wins).toBe(3);
    const manual = calculateWn8({
      battles: 20, wins: 9, damage_dealt: 20000, frags: 17, spotted: 30, dropped_capture_points: 12,
    }, { ...expected, expDmg: 17500 / 20, expSpot: 25 / 20 });
    expect(plan.score({ ...plan.defaults, damage: 1300 })).toBe(manual);
    expect(plan.preview({ ...plan.defaults, damage: 1300 })).toMatchObject({
      sums: { battles: 20, damage: 20000, wins: 9, spotted: 30 },
      expectedTotals: { expDmg: 17500, expWinRate: 10, expSpot: 25 },
    });
    expect(plan.actual.sums).toMatchObject({ battles: 15, damage: 13500, wins: 6 });
  });

  it('distinguishes a five-game block from the 13-game combined projection', () => {
    const tank = { ...sample, total: 8,
      expected: { ...expected, expDmg: 1820, expFrag: 0.9, expSpot: 1.2 },
      totals: { battles: 8, wins: 4, damage: 14560, kills: 7, spotted: 11, dropped: 5, assist: 2400 } };
    const plan = preparePlan([tank], 'a', false, 5)!;
    expect(plan.current).toBe(1573);
    const scenario = simulate(plan, plan.defaults, 2000)!;
    expect(scenario.projected).toBe(1595);
    expect(scenario.minimum).toEqual({ damage: 2989, rating: 2000, extreme: false });
    expect(plan.preview({ ...plan.defaults, damage: 2989 }).sums.battles).toBe(13);
    expect(plan.score({ ...plan.defaults, damage: 2988 })).toBeLessThan(2000);
  });

  it('bounds invalid inputs and preserves the exact initial totals for repeating decimals', () => {
    const plan = preparePlan([{ ...light, totals: { ...light.totals, battles: 3 } }], 'b', false, 0)!;
    expect(plan.score(plan.defaults)).toEqual(plan.current);
    for (const patch of [{ damage: -1 }, { damage: NaN }, { wins: 4 }, { spotted: 46 }, { kills: 2.5 }]) {
      expect(simulate(plan, { ...plan.defaults, ...patch }, 2000)).toBeNull();
    }
    expect(simulate(plan, plan.defaults, Infinity)).toBeNull();
  });

  it('respects linked caps and jointly recomputes trade-offs', () => {
    const plan = preparePlan([sample], 'a', false, 0)!;
    const capped = simulate(plan, { ...plan.defaults, damage: 0, wins: 8 }, 2000)!;
    expect(capped.changes.find(c => c.key === 'wins')?.delta).toBe(0);
    expect(capped.changes.find(c => c.key === 'spotted')?.delta).toBe(0);
    const projected = simulate(plan, { ...plan.defaults, damage: 1300, wins: 2, kills: 6 }, 2000)!;
    expect(projected.reduced).toEqual(['kills', 'wins']);
    expect(projected.cost).toBeGreaterThan(0);
    expect(projected.projected + projected.cost).toBe(2023);
  });

  it.each([0, 5, 10, 20] as const)('checks both sides of the rounded target at horizon %i', next => {
    const plan = preparePlan([sample, light], 'a', true, next)!;
    for (let target = 200; target <= 3500; target += 137) {
      const min = simulate(plan, plan.defaults, target)!.minimum!;
      expect(plan.score({ ...plan.defaults, damage: min.damage })).toBe(min.rating);
      expect(min.rating).toBeGreaterThanOrEqual(target);
      if (min.damage) expect(plan.score({ ...plan.defaults, damage: min.damage - 1 })).toBeLessThan(target);
    }
  });

  it('distinguishes a zero minimum, a stretch and a target beyond the exploration limit', () => {
    const plan = preparePlan([sample], 'a', false, 5)!;
    expect(simulate(plan, plan.defaults, 100)!.minimum?.damage).toBe(0);
    expect(simulate(plan, plan.defaults, 2500)!.minimum?.extreme).toBe(true);
    expect(simulate(plan, plan.defaults, 9900)!.minimum).toBeNull();
    const extreme = simulate(plan, { ...plan.defaults, kills: 75, wins: 0 }, 1800)!;
    expect(extreme.extremeCounts).toEqual(['kills']);
    expect(extreme.minimum).not.toBeNull();
  });
});
