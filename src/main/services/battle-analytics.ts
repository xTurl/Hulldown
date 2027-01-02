/**
 * Battle analytics: aggregate SQL queries over the parsed battle database
 * (per-map/per-tank stats and economy). Read-only —
 * persistence lives in repos/battles-repo.ts.
 */
import type {
  ReplayMapStat, ReplayTankStat,
} from '../../shared/types';
import { getDb } from './db';
import { DAY } from '../../shared/utils/time';
import { analyticsStart, EARLY_DEATH, VALID_LIFETIME, EXACT, REGION_MATCH, matchWindow } from './review-window';
import { aggregateWnx } from '../../shared/utils/wnx';
import { reportWnx, STUN_SAMPLE, type StunSample } from './wnx-reports';
import { directFire } from '../coach/insights';
import { getVehicle, resolveTankId } from './wg-data';
import { aggregateRatings, type Wn8Expected } from '../../shared/utils/wn8';

export interface RecentTankGroup extends StunSample {
  estimated?: number;
  tankId?: number;
  ambiguous?: number;
  tankKey: string;
  battles: number;
  wins: number;
  damage: number;
  kills: number;
  spotted: number;
  dropped: number;
  assist: number;
}

export function getRecentBattlesByTank(accountId: number, limit: number, region?: string): RecentTankGroup[] {
  return getDb().prepare(`
    WITH recent AS (
      SELECT * FROM battles
      WHERE account_id = ? AND ${REGION_MATCH} AND result != 'incomplete' AND bonus_type = 1 AND vehicle_count = 1
      ORDER BY played_at DESC, id DESC LIMIT ?
    )
    SELECT tank_key as tankKey, MAX(tank_id) as tankId, MIN(tank_id) IS NOT MAX(tank_id) AS ambiguous,
           COUNT(*) as battles, COUNT(*) FILTER (WHERE NOT (${EXACT})) AS estimated,
           SUM(CASE WHEN result='win' THEN 1 ELSE 0 END) as wins,
           SUM(damage) as damage,
           SUM(kills) as kills,
           SUM(spotted) as spotted,
           SUM(dropped_capture) as dropped,
           SUM(assist) as assist, ${STUN_SAMPLE}
    FROM recent
    GROUP BY tank_key
  `).all(accountId, region ?? null, limit) as RecentTankGroup[];
}

// Trends, tank details and economy all use complete Random reports.
function reportWindow(accountId: number, sinceMs: number, region?: string) {
  const now = new Date();
  return matchWindow({ accountId, region, first: analyticsStart(sinceMs, now), last: now.getTime() }, undefined, true);
}

export function getReplayMapStats(accountId: number, sinceMs: number, region?: string): ReplayMapStat[] {
  const { where, params } = reportWindow(accountId, sinceMs, region);
  const maps = getDb().prepare(`
    SELECT map_name AS mapName, COUNT(*) AS battles, COUNT(*) AS reports,
           SUM(result = 'loss') AS losses, SUM(result = 'draw') AS draws,
           SUM(CASE WHEN result='win' THEN 1 ELSE 0 END) as wins,
           ROUND(AVG(CASE WHEN result='win' THEN 100.0 ELSE 0 END), 1) as winRate,
           ROUND(AVG(damage), 0) as avgDamage,
           ROUND(AVG(kills), 2) as avgKills,
           ROUND(AVG(assist), 0) as avgAssist,
           ROUND(AVG(spotted), 2) as avgSpotted
    FROM battles WHERE ${where}
    GROUP BY map_name ORDER BY battles DESC
  `).all(...params) as ReplayMapStat[];
  // A map is a filter, never a denominator. Weight the tanks actually played there.
  const groups = new Map<string, Parameters<typeof aggregateWnx>[0]>();
  const rows = getDb().prepare(`
    SELECT map_name AS mapName, tank_key AS tankKey, MAX(tank_name) AS tankName, MAX(tank_id) AS tankId,
           COUNT(*) AS battles, SUM(damage) AS damage, SUM(assist) AS assist,
           SUM(kills) AS kills, SUM(spotted) AS spotted, ${STUN_SAMPLE}
    FROM battles WHERE ${where}
    GROUP BY map_name, tank_key HAVING COUNT(DISTINCT tank_id) <= 1
  `).all(...params) as (RecentTankGroup & { mapName: string; tankName: string })[];
  for (const row of rows) {
    const group = groups.get(row.mapName) ?? [];
    group.push({ totals: row, ...reportWnx(row.tankId ?? resolveTankId(row.tankKey, row.tankName), row) });
    groups.set(row.mapName, group);
  }
  return maps.map(m => ({ ...m, ...aggregateWnx(groups.get(m.mapName) ?? []) }));
}

export function getReplayTankStats(
  accountId: number, sinceMs: number,
  expectedFor: (tankId: number) => Wn8Expected | undefined,
  resolveId: (key: string, name: string) => number | undefined,
  region?: string,
): ReplayTankStat[] {
  const { where, params } = reportWindow(accountId, sinceMs, region);
  const rows = getDb().prepare(`
    SELECT MAX(tank_name) AS tankName, tank_key AS tankKey, COUNT(*) AS battles,
           MAX(tank_id) AS tankId, MIN(tank_id) IS NOT MAX(tank_id) AS ambiguous, COUNT(*) AS reports,
           SUM(result = 'loss') AS losses, SUM(result = 'draw') AS draws,
           AVG(survived) * 100 AS survivalRate, SUM(damage) AS damage, SUM(kills) AS kills,
           SUM(assist) AS assist, SUM(spotted) AS spotted, SUM(dropped_capture) AS dropped,
           SUM(CASE WHEN result='win' THEN 1 ELSE 0 END) as wins,
           ROUND(AVG(CASE WHEN result='win' THEN 100.0 ELSE 0 END), 1) as winRate,
           ROUND(AVG(damage), 0) as avgDamage,
           ROUND(AVG(kills), 2) as avgKills,
           ROUND(AVG(assist), 0) as avgAssist,
           ROUND(AVG(spotted), 2) as avgSpots,
           ROUND(AVG(damage_blocked), 0) as avgBlocked,
           SUM(net_credits) as netCredits,
           COUNT(*) FILTER (WHERE duration > 0) AS timed,
           ROUND(3600.0 * SUM(net_credits) FILTER (WHERE duration > 0) / NULLIF(SUM(duration) FILTER (WHERE duration > 0), 0)) AS hourly,
           AVG(1.0 * (damage + assist) * (damage + assist)) AS square,
           COUNT(*) FILTER (WHERE ${EARLY_DEATH}) AS early, COUNT(*) FILTER (WHERE ${VALID_LIFETIME}) AS clocks,
           COUNT(*) FILTER (WHERE damage = 0 AND assist = 0) AS zero,
           COUNT(*) FILTER (WHERE shots >= hits AND hits >= 4 AND pens BETWEEN 0 AND hits) AS eligiblePen,
           COUNT(*) FILTER (WHERE shots >= hits AND hits >= 4 AND pens >= 0 AND pens * 2 < hits) AS poorPen,
           MAX(marks_on_gun) AS marks,
           MAX(mark_of_mastery) as bestMastery, ${STUN_SAMPLE}
    FROM battles WHERE ${where}
    GROUP BY tank_key ORDER BY battles DESC
  `).all(...params) as (Omit<ReplayTankStat, 'wn8' | 'wnx' | 'hasExpectedValues'> & RecentTankGroup &
    Omit<NonNullable<ReplayTankStat['practice']>, 'variation' | 'combined'> & { square: number })[];
  return rows.map(({ damage, kills, assist, spotted, dropped, ambiguous, square, hourly, timed, early, clocks, zero, marks, eligiblePen, poorPen,
    stunBattles, stunDamage, stunKills, stunSpots, stunAssistance, ...row }) => {
    const tankId = ambiguous ? undefined : row.tankId ?? resolveId(row.tankKey, row.tankName);
    const expected = tankId ? expectedFor(tankId) : undefined;
    const totals = { battles: row.battles, wins: row.wins, damage, kills, assist, spotted, dropped };
    const sample = reportWnx(tankId, { stunBattles, stunDamage, stunKills, stunSpots, stunAssistance });
    const { wn8, wnx, wnxRated } = aggregateRatings([{ totals, expected, ...sample }]);
    const combined = (damage + assist) / row.battles;
    const vehicle = getVehicle(tankId);
    const practice = {
      tier: vehicle?.tier, hourly, timed, early, clocks, zero, marks, combined: Math.round(combined),
      variation: combined ? Math.sqrt(Math.max(0, square - combined * combined)) / combined : null,
      poorPen, eligiblePen: directFire({ tankType: vehicle?.type }) ? eligiblePen : 0,
    };
    return { ...row, practice, tankId, wn8, wnx, wnxRated, wnxFallback: sample.wnxExpected?.fallback, hasExpectedValues: !!expected };
  });
}

export interface ReplayTankContext {
  battles: number;
  winRate: number;
  avgDamage: number;
  avgAssist: number;
  accuracy: number;       // hits/shots %
  penRate: number;        // pens/hits %
  avgDmgReceived: number;
  avgDmgBlocked: number;
  avgLifePct: number;     // lifeTime/duration %
  avgNetCredits: number;
  bestMastery: number;
  mapStats: { mapName: string; battles: number; winRate: number; avgDamage: number }[];
}

export function getReplayTankContext(
  accountId: number,
  tankName: string,
  sinceMs = 30 * DAY,
  tankKey?: string,
  region?: string,
): ReplayTankContext | null {
  const match = tankKey ? 'tank_key' : 'tank_name';
  const { where, params } = reportWindow(accountId, sinceMs, region);
  const row = getDb().prepare(`
    SELECT COUNT(*) as battles,
           SUM(CASE WHEN result='win' THEN 1 ELSE 0 END) as wins,
           ROUND(AVG(CASE WHEN result='win' THEN 100.0 ELSE 0 END), 1) as winRate,
           ROUND(AVG(damage), 0) as avgDamage,
           ROUND(AVG(assist), 0) as avgAssist,
           ROUND(CAST(SUM(hits) AS REAL) / NULLIF(SUM(shots), 0) * 100, 1) as accuracy,
           ROUND(CAST(SUM(pens) AS REAL) / NULLIF(SUM(hits), 0) * 100, 1) as penRate,
           ROUND(AVG(damage_received), 0) as avgDmgReceived,
           ROUND(AVG(damage_blocked), 0) as avgDmgBlocked,
           ROUND(AVG(CAST(life_time AS REAL) / NULLIF(duration, 0) * 100), 1) as avgLifePct,
           ROUND(AVG(net_credits), 0) as avgNetCredits,
           MAX(mark_of_mastery) as bestMastery
    FROM battles WHERE ${where} AND ${match} = ?
  `).get(...params, tankKey || tankName) as Record<string, number> | undefined;

  if (!row || row.battles === 0) return null;

  const maps = getDb().prepare(`
    SELECT map_name as mapName, COUNT(*) as battles,
           ROUND(AVG(CASE WHEN result='win' THEN 100.0 ELSE 0 END), 1) as winRate,
           ROUND(AVG(damage), 0) as avgDamage
    FROM battles WHERE ${where} AND ${match} = ?
    GROUP BY map_name HAVING COUNT(*) >= 2
    ORDER BY COUNT(*) DESC LIMIT 10
  `).all(...params, tankKey || tankName) as { mapName: string; battles: number; winRate: number; avgDamage: number }[];

  return {
    battles:        row.battles,
    winRate:        row.winRate,
    avgDamage:      row.avgDamage,
    avgAssist:      row.avgAssist,
    accuracy:       row.accuracy ?? 0,
    penRate:        row.penRate ?? 0,
    avgDmgReceived: row.avgDmgReceived,
    avgDmgBlocked:  row.avgDmgBlocked,
    avgLifePct:     row.avgLifePct ?? 0,
    avgNetCredits:  row.avgNetCredits,
    bestMastery:    row.bestMastery ?? 0,
    mapStats:       maps,
  };
}
