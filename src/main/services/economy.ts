import type { BattleRecord } from '../../shared/types';
import type { EconomyFigures, EconomyQuery, EconomyReport, EconomyVehicle } from '../../shared/types/economy';
import { aggregateRatings } from '../../shared/utils/wn8';
import { getDb } from './db';
import { localStart, matchWindow, reviewWindow, sessionWindows, type ReviewWindow } from './review-window';
import { expForTank, getExpectedStatus, getVehicle, resolveTankId } from './wg-data';
import { reportWnx } from './wnx-reports';

type Row = Pick<BattleRecord, 'tankId' | 'tankKey' | 'tankName' | 'credits' | 'netCredits' | 'repairCost'
  | 'ammoCost' | 'consumableCost' | 'result' | 'shots' | 'damage' | 'duration' | 'kills' | 'assist'
  | 'stunAssist' | 'spotted' | 'droppedCapture'> & { day: string; at: number };

function select(window: ReviewWindow) {
  const { where, params } = matchWindow(window, undefined, true);
  return getDb().prepare(`
    SELECT played_at AS at, strftime('%Y-%m-%d', played_at / 1000, 'unixepoch', 'localtime') AS day,
      tank_id AS tankId, tank_key AS tankKey, tank_name AS tankName, result, duration,
      credits, net_credits AS netCredits, repair_cost AS repairCost, ammo_cost AS ammoCost,
      consumable_cost AS consumableCost, shots, damage, kills, assist, spotted,
      stun_assist AS stunAssist, dropped_capture AS droppedCapture
    FROM battles WHERE ${where} ORDER BY played_at, id
  `).all(...params) as Row[];
}

const ratio = (value: number, count: number) => count ? Math.round(value / count) : null;

function figures(rows: Row[]): EconomyFigures {
  let gross = 0, repairs = 0, net = 0, ammo = 0, consumables = 0, detailed = 0;
  let shots = 0, damage = 0, timed = 0, seconds = 0, timedNet = 0;
  let profitable = 0, wins = 0, losses = 0, won = 0, lost = 0;
  const values: number[] = [];
  for (const b of rows) {
    gross += b.credits;
    net += b.netCredits;
    repairs += b.repairCost;
    damage += b.damage;
    if (b.ammoCost != null && b.consumableCost != null &&
        b.ammoCost + b.consumableCost === b.credits - b.repairCost - b.netCredits) {
      detailed++;
      ammo += b.ammoCost;
      consumables += b.consumableCost;
      shots += b.shots;
    }
    // A missing clock excludes both the payout and duration from the hourly rate.
    if (b.duration > 0) {
      timed++;
      seconds += b.duration;
      timedNet += b.netCredits;
    }
    values.push(b.netCredits);
    if (b.netCredits > 0) profitable++;
    if (b.result === 'win') { wins++; won += b.netCredits; }
    if (b.result === 'loss') { losses++; lost += b.netCredits; }
  }
  values.sort((a, b) => a - b);
  const n = rows.length;
  return {
    battles: n, gross, repairs, net, ammo, consumables, detailed, timed, profitable,
    unsplit: gross - net - repairs - ammo - consumables, average: Math.round(net / n),
    best: values[n - 1], worst: values[0], hourly: ratio(timedNet * 3600, seconds),
    median: Math.round((values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2),
    perShot: ratio(ammo, shots), perDamage: ratio((gross - net) * 1000, damage),
    winNet: ratio(won, wins), lossNet: ratio(lost, losses), winRate: wins * 100 / n, damage: Math.round(damage / n),
  };
}

function bands(rows: Row[], group: (row: Row) => number) {
  return [...Map.groupBy(rows, group)].sort(([a], [b]) => a - b).map(([start, sample]) => ({
    start, battles: sample.length, average: Math.round(sample.reduce((sum, b) => sum + b.netCredits, 0) / sample.length),
  }));
}

function filterRows(rows: Row[], query: EconomyQuery) {
  const vehicles: EconomyVehicle[] = [];
  const selected = new Map<string, { vehicle: EconomyVehicle; id?: number; sample: Row[] }>();
  for (const [key, sample] of Map.groupBy(rows, b => b.tankKey)) {
    const ids = new Set(sample.flatMap(b => b.tankId ? [b.tankId] : []));
    const name = (sample[0].tankName || key).replace(/ v\d+$/, '');
    const id = ids.size > 1 ? undefined : [...ids][0] ?? resolveTankId(key, name);
    const data = getVehicle(id);
    const vehicle = { name, key, tier: data?.tier, type: data?.type, premium: data?.is_premium };
    vehicles.push(vehicle);
    if ((query.tankKey == null || key === query.tankKey) &&
        (query.tier == null || vehicle.tier === query.tier) &&
        (query.type == null || vehicle.type === query.type) &&
        (query.premium == null || vehicle.premium === query.premium)) selected.set(key, { vehicle, id, sample });
  }
  return { vehicles, selected, matches: rows.filter(b => selected.has(b.tankKey)) };
}

export function getEconomy(accountId: number, query: EconomyQuery, region?: string, now = new Date()): EconomyReport {
  const { period } = query;
  const [current, previous] = period === 'last'
    ? sessionWindows(accountId, 2, now.getTime(), undefined, region)
    : [reviewWindow(accountId, { period }, now, region), period === 'all' ? undefined :
      { accountId, region, first: localStart(period * 2, now), last: localStart(period, now) - 1 }];
  const { vehicles, selected, matches } = filterRows(current ? select(current) : [], query);
  const prior = previous && matches.length ? filterRows(select(previous), query) : undefined;
  getExpectedStatus();
  const tanks = [...selected.values()].map(({ vehicle, id, sample }) => {
    const totals = { battles: sample.length, wins: 0, damage: 0, assist: 0, kills: 0, spotted: 0, dropped: 0 };
    for (const b of sample) {
      totals.wins += Number(b.result === 'win');
      totals.damage += b.damage;
      totals.assist += b.assist;
      totals.kills += b.kills;
      totals.spotted += b.spotted;
      totals.dropped += b.droppedCapture;
    }
    const group = reportWnx(id, sample);
    const { wn8, wnx, wnxRated } = aggregateRatings([{ totals, ...group, expected: id ? expForTank(id) : undefined }]);
    const earlier = prior?.selected.get(vehicle.key);
    const previousAmmo = earlier && earlier.id === id && earlier.sample.length >= 5 &&
      earlier.sample.every(b => b.ammoCost != null)
      ? Math.round(earlier.sample.reduce((n, b) => n + b.ammoCost!, 0) / earlier.sample.length) : undefined;
    return { ...vehicle, ...figures(sample), previousAmmo, wn8, wnx, wnxRated, wnxFallback: group.wnxExpected?.fallback };
  });
  const days = [...Map.groupBy(matches, b => b.day)].map(([day, sample]) => ({
    tankKeys: !query.tankKey && (query.type || query.tier || query.premium != null)
      ? [...new Set(sample.map(b => b.tankKey))] : undefined,
    day, battles: sample.length, wins: sample.filter(b => b.result === 'win').length,
    grossCredits: sample.reduce((n, b) => n + b.credits, 0),
    netCredits: sample.reduce((n, b) => n + b.netCredits, 0),
    totalRepairs: sample.reduce((n, b) => n + b.repairCost, 0),
  }));
  return {
    vehicles, tanks, days, totals: matches.length ? figures(matches) : null, previous: prior?.matches.length ? figures(prior.matches) : null,
    timeline: days.length === 1 ? matches.map(({ at, credits, netCredits }) => ({ at, grossCredits: credits, netCredits })) : undefined,
    tiers: bands(matches, b => selected.get(b.tankKey)?.vehicle.tier ?? 0),
    damage: bands(matches, b => Math.min(5000, Math.floor(b.damage / 1000) * 1000)),
    distribution: bands(matches, b => Math.max(-100000, Math.min(100000, Math.floor(b.netCredits / 25000) * 25000))),
  };
}
