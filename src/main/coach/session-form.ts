import { earlyExit, validLifetime } from '../../shared/utils/training';
import { change, directFire, eligible, type Sample } from './insights';
import type { ReplayEvidence } from '../services/replay-evidence';
import type { FormSignal } from '../../shared/types/insights';

// Both blocks stay within this session, vehicle and mode. Never infer the
// player's state of mind or count a missing clock as a survived opening.
export function sessionForm(games: Sample[], sparse: Set<string>, evidence: Map<number, ReplayEvidence>): FormSignal[] {
  const output: FormSignal[] = [];
  for (const rows of Map.groupBy(games, b => JSON.stringify([b.tankKey, b.battleType])).values()) {
    const tank = rows[0];
    if (rows.length < 8 || sparse.has(tank.tankKey)) continue;
    const size = Math.min(12, Math.ceil(rows.length / 2));
    const recent = rows.slice(-size), previous = rows.slice(-size - 12, -size);
    function check(kind: FormSignal['kind'], valid: (b: Sample) => boolean, measure: (b: Sample[]) => number,
      moved: (a: Sample[], b: Sample[]) => boolean) {
      const a = recent.filter(valid), b = previous.filter(valid);
      if (a.length < 4 || b.length < 4 || a.length * 3 < recent.length * 2 || b.length * 3 < previous.length * 2 || !moved(a, b)) return;
      output.push({ key: tank.tankKey, name: tank.tankName, mode: tank.battleType, kind,
        recent: Math.round(measure(a)), previous: Math.round(measure(b)), ids: a.map(x => x.id), earlier: b.length });
    }
    const early = (xs: Sample[]) => xs.filter(earlyExit).length;
    check('early', validLifetime, early, (a, b) => early(a) >= 3 && 10 * (early(a) * b.length - early(b) * a.length) >= 3 * a.length * b.length);
    const total = (xs: Sample[], k: 'hits' | 'pens') => xs.reduce((sum, x) => sum + x[k], 0);
    if (directFire(tank)) check('penetration', b => eligible(b, 'penetration'),
      xs => 100 * total(xs, 'pens') / total(xs, 'hits'), (a, b) => change(a, b, 'penetration').direction === 'down');
    const average = (xs: Sample[], value: (b: Sample) => number) => xs.reduce((n, b) => n + value(b), 0) / xs.length;
    const impact = (b: Sample) => b.damage + b.assist;
    const light = tank.tankType === 'lightTank';
    check(light ? 'combined' : 'damage', () => true, xs => average(xs, b => light ? impact(b) : b.damage),
      (a, b) => change(a, b, light ? 'combined' : 'damage').direction === 'down' && average(a, impact) < average(b, impact));
    // Only opponents with HP damage in both directions. These are aggregate
    // duels, not a reconstruction of individual shot order.
    const trades = new Map<number, number>();
    for (const row of [...recent, ...previous]) {
      const pairs = evidence.get(row.id)?.duels?.filter(d => d.taken > 0 && d.dealt > 0);
      if (pairs?.length) trades.set(row.id, pairs.reduce((s, d) => s + d.dealt - d.taken, 0));
    }
    const balance = (x: Sample) => trades.get(x.id)!;
    const mean = (xs: Sample[]) => average(xs, balance);
    check('trades', b => trades.has(b.id), mean, (a, b) => mean(a) < 0 && mean(b) - mean(a) >= 300 &&
      a.filter(x => balance(x) < 0).length > a.length / 2);
  }
  return output;
}
