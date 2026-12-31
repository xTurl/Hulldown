import type { EconomyFigures, EconomyReport, EconomyTank } from '../../../shared/types/economy';
import { tr } from '../../i18n';
import { number, signed, fixed } from '../../utils/format';

export const color = (n: number | null) => !n ? '' : n > 0 ? 'positive' : 'negative';
export const percent = (n: number) => fixed(n, 1) + '%';
export const rate = (s: EconomyFigures) => s.profitable * 100 / s.battles;
export const nullable = (n: number | null) => n == null ? '—' : signed(n);

export const minimumRankingBattles = 5;

export function insights({ tanks, totals, previous }: EconomyReport) {
  if (!totals) return [];
  const tips: string[] = [];
  const eligible = tanks.filter(t => t.timed >= minimumRankingBattles && t.hourly != null);
  const fastest = eligible.sort((a, b) => b.hourly! - a.hourly!)[0];
  const loss = tanks.filter(t => t.battles >= 5 && t.net < 0).sort((a, b) => a.net - b.net)[0];
  if (eligible.length >= 2 && fastest.hourly! > 0) {
    tips.push(tr('{0} earned the most per battle hour ({1} credits). Only vehicles with at least 5 timed battles qualify.',
      fastest.name, number(fastest.hourly!)));
  }
  if (loss && fastest && fastest.average > 0 && fastest !== loss) {
    tips.push(tr('At {0}’s average profit, about {1} battles would cover the {2} credits lost on {3}.',
      fastest.name, number(Math.ceil(-loss.net * fastest.battles / fastest.net)), number(-loss.net), loss.name));
  }
  const rising = tanks.flatMap(t => {
    const prior = t.previousAmmo;
    if (!prior?.total || t.detailed !== t.battles || t.battles < 5) return [];
    // Divide once so an exact 20% increase reaches the threshold even for fractional averages.
    return [{ name: t.name, ratio: (t.ammo * prior.battles) / (prior.total * t.battles) }];
  }).sort((a, b) => b.ratio - a.ratio)[0];
  if (rising && rising.ratio >= 1.2) {
    tips.push(tr('{0} spent {1} more on ammo per battle than in the previous period. Check the cost per shot.',
      rising.name, percent((rising.ratio - 1) * 100)));
  }
  if (previous && previous.battles >= 5 && totals.battles >= 5) {
    const delta = totals.average - previous.average;
    if (delta) tips.push(tr('Net credits per battle changed by {0} compared with the previous period. Compare the cost per shot and repairs.',
      signed(delta)));
  }
  if (totals.detailed === totals.battles && totals.detailed >= 5 && totals.ammo > (totals.gross - totals.net) / 2) {
    tips.push(tr('Ammunition accounts for {0} of all costs. Check the cost per shot on your most expensive vehicles.',
      percent(totals.ammo * 100 / (totals.gross - totals.net))));
  }
  if (!tips.length && totals.battles >= 5) {
    tips.push(tr('You made a profit in {0} of battles. Compare the median ({1}) with the average ({2}) to spot the effect of extreme results.',
      percent(rate(totals)), signed(totals.median), signed(totals.average)));
  }
  if (!tips.length) tips.push(tr('Collect five full reports to see spending tips. Compare vehicles after five timed battles in each.'));
  return tips.slice(0, 3);
}

export const vehicleMetrics = {
  battles: 'Battles', average: 'Net / battle', hourly: 'Net / hour', profitable: 'Profitable',
  median: 'Median', net: 'Net credits', gross: 'Gross / battle', repairs: 'Repairs / battle',
  ammo: 'Ammo / battle', consumables: 'Consumables / battle', perShot: 'Ammo / shot',
  perDamage: 'Cost / 1,000 damage', winNet: 'Net / win', lossNet: 'Net / loss',
  winRate: 'Win rate', damage: 'Avg damage', wn8: 'WN8', wnx: 'WNX',
};
export type Metric = keyof typeof vehicleMetrics;

export function value(t: EconomyTank, key: Metric) {
  if (key === 'profitable') return rate(t);
  if (key === 'ammo' || key === 'consumables') return t.detailed ? Math.round(t[key] / t.detailed) : null;
  if (key === 'gross' || key === 'repairs') return Math.round(t[key] / t.battles);
  return t[key];
}

export function rankVehicles(tanks: EconomyTank[], metric: Metric, ascending: boolean, minimum = minimumRankingBattles) {
  const ranked: EconomyTank[] = [], below: EconomyTank[] = [];
  for (const tank of tanks) {
    // Only timed reports contribute to the hourly rate.
    const count = metric === 'hourly' ? tank.timed : tank.battles;
    if (count >= minimum) ranked.push(tank);
    else below.push(tank);
  }
  ranked.sort((a, b) => {
    const x = value(a, metric), y = value(b, metric);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return (ascending ? x - y : y - x) || b.battles - a.battles || a.name.localeCompare(b.name);
  });
  below.sort((a, b) => b.battles - a.battles || a.name.localeCompare(b.name));
  return { ranked, below };
}

export function formatted(t: EconomyTank, key: Metric) {
  const n = value(t, key);
  if (n == null) return '—';
  if (key === 'profitable' || key === 'winRate') return percent(n);
  return netMetrics.includes(key) ? signed(n) : number(n);
}

export const netMetrics: Metric[] = ['average', 'hourly', 'net', 'median', 'winNet', 'lossNet'];
