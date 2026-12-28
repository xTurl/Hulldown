import { tr } from '../i18n';
import type { EconomyDay } from '../../shared/types';
import { number } from '../utils/format';

export function wnxCaption(value: number | null, estimated: boolean, fallback?: number) {
  if (value == null) return tr('No data');
  return (estimated ? '≈' : '') + number(value) +
    (fallback ? ' * ' + tr('Tomato.gg fallback') : '');
}

export function ratedBattles(rated: number | null | undefined, total: number) {
  if (rated != null && rated > total) return tr('Out of sync · {0} rated, {1} on account', number(rated), number(total));
  return rated == null ? tr('Coverage unknown') : `${number(rated)}/${number(total)} ${tr('rated')}`;
}

export function economyTotals(days: EconomyDay[]) {
  const totals = days.reduce(
    (sum, day) => ({
      grossCredits: sum.grossCredits + day.grossCredits,
      totalRepairs: sum.totalRepairs + day.totalRepairs,
      netCredits: sum.netCredits + day.netCredits,
      battles: sum.battles + day.battles,
    }),
    { grossCredits: 0, totalRepairs: 0, netCredits: 0, battles: 0 },
  );
  return { ...totals, otherCosts: totals.grossCredits - totals.totalRepairs - totals.netCredits };
}

export function barScale(metric: string, values: number[]) {
  return metric === 'winRate' ? 100 : Math.max(0, ...values) || 1;
}

export function chartDestination(key: string, index: number, count: number) {
  switch (key) {
    case 'Home': return 0;
    case 'End': return count - 1;
    case 'ArrowLeft': return Math.max(0, index - 1);
    case 'ArrowRight': return Math.min(count - 1, index + 1);
  }
}
