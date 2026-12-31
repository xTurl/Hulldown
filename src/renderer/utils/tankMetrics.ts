import { locale } from '../i18n';
import type { ReplayTankStat, Tank, TankComparison } from '../../shared/types';

export const tankPeriods = [7, 30, 60, 0] as const;
export type TankPeriod = typeof tankPeriods[number];

export function tankPeriod(value: unknown): TankPeriod {
  return tankPeriods.find(days => String(days) === value) ?? 30;
}

export function tankPeriodLabel(days: TankPeriod) {
  return days ? `Last ${days} days` : 'All time';
}

// Match analyticsStart's local calendar days. Session has no native 60-day preset.
export function tankWindow(days: TankPeriod, now = new Date()) {
  if (days === 60) {
    const fromMs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1).getTime();
    return { period: 'all', fromMs } as const;
  }
  return { period: days || 'all' } as const;
}

export function tankHistory(key: string, days: TankPeriod) {
  return { path: '/', query: { ...tankWindow(days), tank: key, reports: '1' } };
}

export const nations: Record<string, string> = {
  france: 'FR', germany: 'DE', usa: 'US', ussr: 'USSR', uk: 'UK', japan: 'JP', china: 'CN',
  czech: 'CZ', sweden: 'SE', poland: 'PL', italy: 'IT', netherlands: 'NL', pan_america: 'PAN',
};

export function nationName(nation: string) {
  if (['usa', 'ussr', 'uk'].includes(nation)) return nation.toUpperCase();
  if (nation === 'czech') return 'Czechoslovakia';
  return nation.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// Older career details stored only the two components. An explicit null means
// the total is unknown, for example when artillery stun assistance is missing.
function averageAssist(t: Tank | ReplayTankStat) {
  if (t.avgAssist !== undefined) return t.avgAssist;
  if ('name' in t && t.avgDamageAssisted != null && t.avgDamageAssistedTrack != null)
    return t.avgDamageAssisted + t.avgDamageAssistedTrack;
  return null;
}

// Keep missing values distinct from measured zero, including unrated vehicles.
export function tankMetrics(t: Tank | ReplayTankStat) {
  const career = 'name' in t;
  return {
    battles: t.battles, wins: t.wins, winRate: t.winRate,
    wn8: t.hasExpectedValues ? t.wn8 : null,
    wnx: t.wnx ?? null,
    avgDamage: t.avgDamage,
    avgAssist: averageAssist(t),
    radio: career ? t.avgDamageAssisted : null,
    tracking: career ? t.avgDamageAssistedTrack : null,
    avgBlocked: career ? t.avgDamageBlocked : t.avgBlocked,
    avgKills: career ? t.avgFrags : t.avgKills,
    avgSpots: career ? t.avgSpots : null,
    survivalRate: t.survivalRate,
    avgXp: career ? t.avgXp : null,
    netCredits: career ? null : t.netCredits,
    bestMastery: career ? null : t.bestMastery,
  };
}

export type Metric = keyof ReturnType<typeof tankMetrics>;
export const metricNames: Record<Metric, string> = {
  battles: 'Battles', wins: 'Wins', winRate: 'Win rate', wn8: 'WN8', wnx: 'WNX',
  avgDamage: 'Avg damage', avgAssist: 'Avg assist', radio: 'Spotting assist', tracking: 'Tracking assist',
  avgBlocked: 'Avg blocked', avgKills: 'Avg kills', avgSpots: 'Avg spots', survivalRate: 'Survival',
  avgXp: 'Avg XP', netCredits: 'Net credits', bestMastery: 'Best mastery',
};

export function formatMetric(key: Metric, value: number | null, difference = false) {
  if (value == null || !Number.isFinite(value)) return '—';
  const percent = key === 'winRate' || key === 'survivalRate';
  const digits = percent ? 1 : key === 'avgKills' || key === 'avgSpots' ? 2 : 0;
  const rounded = Number(value.toFixed(digits));
  return (difference && rounded > 0 ? '+' : '') +
    (rounded || 0).toLocaleString(locale.value, {
      minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: key !== 'wn8' && key !== 'wnx',
    }) +
    (percent ? (difference ? ' pp' : '%') : '');
}

export function difference(key: Metric, a: number | null, b: number | null) {
  return formatMetric(key, a != null && b != null ? a - b : null, true);
}

export const vehicleNames = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

export function searchKey(name: string) {
  return name.normalize('NFD').toLowerCase().replace(/[\p{M}\s.-]/gu, '');
}

export type TankOption = Pick<Tank, 'tankId' | 'name' | 'tier' | 'type' | 'nation'>
  & Partial<Pick<Tank, 'battles' | 'isPremium'>>;

export function tankMatches<T extends TankOption>(vehicles: T[], text: string, excludedId?: number) {
  const query = searchKey(text);
  const rank = (name: string) => {
    const key = searchKey(name);
    return key === query ? 0 : key.startsWith(query) ? 1 : 2;
  };
  return vehicles.filter(t => t.tankId !== excludedId && searchKey(t.name).includes(query))
    .sort((a, b) => rank(a.name) - rank(b.name) || (b.battles ?? 0) - (a.battles ?? 0) || vehicleNames.compare(a.name, b.name));
}

export function compareValues(a: number | string | null, b: number | string | null, ascending: boolean) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  const order = typeof a === 'number' && typeof b === 'number'
    ? a - b : vehicleNames.compare(String(a), String(b));
  return ascending ? order : -order;
}

export const MIN_PRACTICE_BATTLES = 5;
export const MIN_DAMAGE_DROP = 150;
export const MIN_DAMAGE_DROP_PERCENT = 20;

export function comparableDamage({ recent, baseline }: TankComparison) {
  return recent.battles >= MIN_PRACTICE_BATTLES && baseline.battles >= MIN_PRACTICE_BATTLES;
}

export function practiceDrop(comparison: TankComparison) {
  const { recent, baseline } = comparison;
  if (!comparableDamage(comparison)) return null;
  // Compare exact averages before rounding the two values for the table.
  const before = baseline.totalDamage * recent.battles;
  const drop = before - recent.totalDamage * baseline.battles;
  if (drop < MIN_DAMAGE_DROP * baseline.battles * recent.battles || drop * 100 < before * MIN_DAMAGE_DROP_PERCENT) return null;
  return {
    earlierBattles: baseline.battles, earlierDamage: baseline.avgDamage,
    damageDelta: recent.avgDamage - baseline.avgDamage,
    assistDelta: recent.avgAssist - baseline.avgAssist,
    survivalDelta: recent.survivalRate - baseline.survivalRate,
  };
}
