import type { Wn8TankSample } from '../types/wn8-lab';
import { aggregateRatings, ratingInputs, validExpected } from './wn8';

export type Horizon = 0 | 5 | 10 | 20;
export const metrics = ['damage', 'kills', 'spotted', 'dropped', 'wins'] as const;
export type Metric = typeof metrics[number];
/** Damage is an average. Events are whole counts in the edited block. */
export type Assumptions = Record<Metric, number>;

export function canSimulate(tank: Wn8TankSample) {
  return validExpected(tank.expected) && tank.totals.battles > 0;
}

/** next=0 replaces the chosen tank's reports. Otherwise keep the full sample
 * and append a separate block with the chosen tank's own XVM expectations. */
export function preparePlan(tanks: Wn8TankSample[], key: string, all: boolean, next: Horizon) {
  const tank = tanks.find(t => t.key === key);
  if (!tank || !canSimulate(tank)) return null;
  const { totals, expected } = tank;
  const selected = all ? tanks : [tank];
  const fixed = ratingInputs(next ? selected : selected.filter(t => t.key !== key));
  const baseline = aggregateRatings(selected);
  if (baseline.wn8 == null || !expected) return null;
  const n = next || totals.battles;
  const count = (value: number) => Math.round(value * n / totals.battles);
  const defaults: Assumptions = {
    damage: totals.damage / totals.battles, kills: count(totals.kills),
    spotted: count(totals.spotted), dropped: count(totals.dropped), wins: count(totals.wins),
  };
  // Lab exploration bounds. Retain even exceptional observed damage or defence.
  const limits: Assumptions = {
    damage: Math.max(15000, Math.ceil(defaults.damage)), kills: 15 * n, spotted: 15 * n,
    dropped: Math.max(100 * n, defaults.dropped), wins: n,
  };

  // All non-damage inputs in the block are already integer totals.
  const block = (a: Assumptions) => ({
    expected, totals: { ...a, battles: n, damage: Math.round(a.damage * n), assist: 0 },
  });
  const score = (a: Assumptions) => aggregateRatings([block(a)], fixed).wn8!;
  return {
    tank, n, next, defaults, limits, score, current: baseline.wn8, rated: baseline.rated,
    actual: ratingInputs(selected),
    preview: (a: Assumptions) => ratingInputs([block(a)], fixed),
    full: selected.reduce((sum, t) => sum + t.totals.battles, 0),
    total: selected.reduce((sum, t) => sum + t.total, 0),
    // Soft limits for recommending practice. Use the higher of the player's
    // history and XVM, with a floor for sparse events such as base defence.
    extremeAbove: {
      damage: 2 * Math.max(defaults.damage, expected.expDmg),
      kills: n * Math.max(4, 2 * totals.kills / totals.battles, 2 * expected.expFrag),
      spotted: n * Math.max(6, 2 * totals.spotted / totals.battles, 2 * expected.expSpot),
      dropped: n * Math.max(10, 2 * totals.dropped / totals.battles, 2 * expected.expDef),
    },
  };
}
export type Wn8Plan = NonNullable<ReturnType<typeof preparePlan>>;

function minimumDamage(plan: Wn8Plan, inputs: Assumptions, target: number) {
  const score = (damage: number) => plan.score({ ...inputs, damage });
  // All corrected ratios and their products are nonnegative and monotone
  // in damage with the other inputs fixed. Search the rounded rating itself.
  let lo = 0;
  let hi = plan.limits.damage;
  if (!Number.isSafeInteger(hi) || score(hi) < target) return null;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (score(mid) >= target) hi = mid;
    else lo = mid + 1;
  }
  const rating = score(lo);
  if (rating < target || (lo > 0 && score(lo - 1) >= target)) return null;
  return { damage: lo, rating, extreme: lo > plan.extremeAbove.damage };
}

export function simulate(plan: Wn8Plan, inputs: Assumptions, target: number) {
  if (!Number.isSafeInteger(target) || target <= 0 ||
    metrics.some(k => !Number.isFinite(inputs[k]) || inputs[k] < 0 || inputs[k] > plan.limits[k] ||
      (k !== 'damage' && !Number.isSafeInteger(inputs[k])))) return null;

  const projected = plan.score(inputs);
  const changes = metrics.map(key => {
    const amount = Math.min(plan.limits[key] - inputs[key], key === 'damage' ? 300 : key === 'dropped' ? 5 : 1);
    const delta = plan.score({ ...inputs, [key]: inputs[key] + amount }) - projected;
    return { key, amount, delta };
  });
  const biggest = Math.max(...changes.map(c => c.delta));
  const reduced = metrics.filter(k => inputs[k] < plan.defaults[k]);
  const extremeCounts = (['kills', 'spotted', 'dropped'] as const).filter(k => inputs[k] > plan.extremeAbove[k]);
  const restored = { ...inputs };
  for (const key of reduced) restored[key] = plan.defaults[key];
  return {
    projected, changes, biggest, reduced, extremeCounts, cost: plan.score(restored) - projected,
    minimum: minimumDamage(plan, inputs, target),
  };
}
