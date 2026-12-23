import type { BattleRecord, SessionFigures, TodaySession } from '../../shared/types';
import { aggregateRatings, type Wn8Expected } from '../../shared/utils/wn8';
import { isReport } from '../../shared/utils/training';
import { addTotals, gapsForTank, sumBattles, type Totals } from './dossier';
import { getBattlesInWindow } from './repos/battles-repo';
import { expForTank, resolveTankId } from './wg-data';

export interface TankFigures {
  totals: Totals;
  expected?: Wn8Expected;
}

// The nonlinear formula must run once on actual and expected totals, not
// on an average of the individual battle or tank ratings.
export function sessionFigures(groups: TankFigures[], totalNetCredits: number): SessionFigures {
  const all = sumBattles([]);
  for (const { totals } of groups) addTotals(all, totals);
  const n = all.battles || 1;
  return {
    battles: all.battles, wins: all.wins, losses: all.losses, draws: all.draws, totalWins: all.wins,
    totalDamage: all.damage, totalFrags: all.kills, totalSpotted: all.spotted, totalDropped: all.dropped,
    avgDamage: Math.round(all.damage / n), avgAssist: Math.round(all.assist / n),
    avgFrags: all.kills / n, avgSpots: all.spotted / n, winRate: all.wins / n * 100,
    survivalRate: all.survived / n * 100, tankCount: groups.filter(g => g.totals.battles).length,
    totalNetCredits, ...aggregateRatings(groups),
  };
}

export function getSessionReport(accountId: number, days: number, key?: string, now = new Date(), region?: string): TodaySession | null {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
  const groups = new Map<string, BattleRecord[]>();
  for (const b of getBattlesInWindow(accountId, start.getTime() - 1, now.getTime(), region)) {
    if (b.bonusType !== 1) continue;
    const rows = groups.get(b.tankKey) ?? [];
    rows.push(b);
    groups.set(b.tankKey, rows);
  }
  if (!groups.size) return null;
  const tanks = [...groups].map(([key, rows]) => ({ key, name: rows[0].tankName })).sort((a,b) => a.name.localeCompare(b.name));
  const reports: TankFigures[] = [], combined: TankFigures[] = [];
  let total = 0, credits = 0;
  for (const [tankKey, rows] of groups) {
    if (key && key !== tankKey) continue;
    total += rows.length;
    const exact = rows.filter(isReport);
    credits += exact.reduce((sum, b) => sum + b.netCredits, 0);
    const ids = new Set(rows.flatMap(b => b.tankId ? [b.tankId] : []));
    let id = ids.size > 1 ? undefined : [...ids][0] ?? resolveTankId(tankKey, rows[0].tankName);
    const totals = sumBattles(rows);
    if (ids.size <= 1 && totals.battles < rows.length) {
      // Only include a group when *all* its unknown battles fit the filter.
      const selected = new Set(rows.map(b => b.arenaId));
      for (const gap of gapsForTank(accountId, tankKey, id, false, region)) {
        if (gap.pending.every(b => selected.has(b.arenaId))) {
          id ??= gap.tankId;
          addTotals(totals, gap.stats);
        }
      }
    }
    const reportIds = new Set(exact.flatMap(b => b.tankId ? [b.tankId] : []));
    const reportId = reportIds.size > 1 ? undefined : [...reportIds][0] ?? resolveTankId(tankKey, rows[0].tankName);
    reports.push({ totals: sumBattles(exact), expected: reportId ? expForTank(reportId) : undefined });
    combined.push({ totals, expected: id ? expForTank(id) : undefined });
  }
  return { tanks, total, reports: sessionFigures(reports, credits), combined: sessionFigures(combined, credits) };
}
