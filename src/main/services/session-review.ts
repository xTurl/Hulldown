import type {
  BattleRecord, SessionFigures, SessionQuery, SessionReview, SessionSummary, TankComparison, TrainingStats,
} from '../../shared/types';
import { calculateWn8, calculateWnx } from '../../shared/utils/wn8';
import { getDb } from './db';
import { addTotals, gapsForTank, sumBattles, type Totals } from './dossier';
import { analyzeReports, type HistoryRow, type Sample } from '../coach/insights';
import { getEvidence, getReviewPage } from './repos/battles-repo';
import {
  EARLY_DEATH, EXACT, LIBRARY_TANK, MULTI_VEHICLE_KEY, REGION_MATCH, matchWindow, reviewWindow, sessionWindows, VALID_LIFETIME, type ReviewWindow,
} from './review-window';
import { sessionFigures, type TankFigures } from './session-report';
import { expForTank, getExpectedStatus, getVehicle, resolveTankId } from './wg-data';

type Rating = 'wn8' | 'wnx';
type Inputs = Pick<BattleRecord, 'bonusType' | 'result' | 'damage' | 'kills' | 'spotted' | 'droppedCapture' | 'assist'>;

function rating(metric: Rating, b: Inputs, tankId?: number) {
  if (b.bonusType !== 1 || b.result === 'incomplete' || !tankId) return undefined;
  const expected = expForTank(tankId);
  if (!expected) return undefined;
  const stats = {
    battles: 1, wins: Number(b.result === 'win'), damage_dealt: b.damage,
    frags: b.kills, spotted: b.spotted, dropped_capture_points: b.droppedCapture,
    avg_damage_assisted_radio: b.assist,
  };
  return metric === 'wn8' ? calculateWn8(stats, expected) : calculateWnx(stats, expected);
}

// SQLite only evaluates this callback for an explicit sort on a derived metric.
// The same calculation powers the visible values. NULLs are always sorted last.
function registerRatingSort(metric: Rating) {
  getDb().function(`battle_${metric}`, (
    id: number | null, key: string, name: string, bonusType: number, result: BattleRecord['result'],
    damage: number, kills: number, spotted: number, droppedCapture: number, assist: number,
  ) => rating(metric, { bonusType, result, damage, kills, spotted, droppedCapture, assist },
    id ?? resolveTankId(key, name)) ?? null);
}

export function enrichBattle(b: BattleRecord): BattleRecord {
  if ((b.vehicleCount ?? 1) > 1) return { ...b, tankId: undefined, tankKey: MULTI_VEHICLE_KEY };
  const tankId = b.tankId ?? resolveTankId(b.tankKey, b.tankName);
  const vehicle = getVehicle(tankId);
  return {
    ...b, tankId, tankName: b.tankName.replace(/ v\d+$/, ''),
    tankType: vehicle?.type, tankIsPremium: vehicle?.is_premium,
    wn8: rating('wn8', b, tankId), wnx: rating('wnx', b, tankId),
  };
}

interface Group extends Totals {
  key: string; name: string; tankId: number | null; ambiguous: number; exact: number;
  first: number; end: number; total: number; credits: number;
  earlyDeaths: number; validLifetime: number;
}

/** One bounded result per tank and source quality, including on an all-time query. */
function groupsInWindow(window: ReviewWindow): Map<string, Group[]> {
  const { where, params } = matchWindow(window);
  const groups = new Map<string, Group[]>();
  const rows = getDb().prepare(`
    SELECT ${window.library ? LIBRARY_TANK : 'tank_key'} AS key, MAX(tank_name) AS name, MAX(tank_id) AS tankId,
           MIN(tank_id) IS NOT MAX(tank_id) AS ambiguous,
           (${EXACT}) AS exact, MIN(played_at) AS first, MAX(played_at + MAX(duration, 0) * 1000) AS end,
           COUNT(*) AS total, SUM(result != 'incomplete') AS battles,
           SUM(result = 'win') AS wins, SUM(result = 'loss') AS losses, SUM(result = 'draw') AS draws,
           SUM(CASE WHEN result != 'incomplete' THEN survived ELSE 0 END) AS survived,
           SUM(CASE WHEN result != 'incomplete' THEN damage ELSE 0 END) AS damage,
           SUM(CASE WHEN result != 'incomplete' THEN kills ELSE 0 END) AS kills,
           SUM(CASE WHEN result != 'incomplete' THEN spotted ELSE 0 END) AS spotted,
           SUM(CASE WHEN result != 'incomplete' THEN assist ELSE 0 END) AS assist,
           SUM(CASE WHEN result != 'incomplete' THEN dropped_capture ELSE 0 END) AS dropped,
           SUM(net_credits) AS credits, SUM(${EARLY_DEATH}) AS earlyDeaths,
           SUM(${VALID_LIFETIME}) AS validLifetime
    FROM battles WHERE ${where}
    GROUP BY key, exact
  `).all(...params) as Group[];
  for (const row of rows) {
    const group = groups.get(row.key) ?? [];
    group.push(row);
    groups.set(row.key, group);
  }
  return groups;
}

function trainingStats(stats: Pick<Totals, 'battles' | 'damage' | 'assist' | 'kills' | 'survived'>, validLifetime: number, earlyDeaths: number): TrainingStats {
  const n = stats.battles || 1;
  return {
    battles: stats.battles,
    avgDamage: Math.round(stats.damage / n), avgAssist: Math.round(stats.assist / n),
    avgKills: stats.kills / n, survivalRate: stats.survived / n * 100, validLifetime, earlyDeaths,
  };
}

const METRICS = `
  played_at AS playedAt, battle_type AS battleType, damage, assist, kills, shots, hits, pens,
  duration, life_time AS lifeTime, survived
`;

// One reusable statement and a narrow projection instead of re-reading achievements,
// economy and other metadata for 30 earlier battles on every tank.
function priorReports({ accountId, first, region }: ReviewWindow) {
  const statement = getDb().prepare(`
    SELECT ${METRICS} FROM battles
    WHERE account_id = ? AND tank_key = ? AND played_at < ? AND bonus_type = 1 AND ${EXACT} AND ${REGION_MATCH}
    ORDER BY played_at DESC, id DESC LIMIT 30
  `);
  return (key: string) => statement.all(accountId, key, first, region ?? null) as (HistoryRow & { kills: number })[];
}

function comparison(exact: Group, previous: (HistoryRow & { kills: number })[]): TankComparison {
  const { key, name, validLifetime, earlyDeaths } = exact;
  const totals = { battles: previous.length, damage: 0, assist: 0, kills: 0, survived: 0 };
  let valid = 0, early = 0;
  for (const b of previous) {
    totals.damage += b.damage;
    totals.assist += b.assist;
    totals.kills += b.kills;
    totals.survived += Number(b.survived);
    if (b.lifeTime > 0 && b.lifeTime <= b.duration) {
      valid++;
      if (!b.survived && b.lifeTime < 120) early++;
    }
  }
  return {
    key, name, recent: trainingStats(exact, validLifetime, earlyDeaths),
    baseline: trainingStats(totals, valid, early),
  };
}

interface ReviewHistory {
  prior: Map<string, HistoryRow[]>;
  sparseTanks: Set<string>;
}

function summarize(window: ReviewWindow, tankKey?: string, history?: ReviewHistory, findGaps = gapsForTank) {
  const previous = history && window.first > 0 ? priorReports(window) : undefined;
  const { accountId, first, last, mapName, library } = window;
  const groups = groupsInWindow(window);
  const reports: (TankFigures & { key: string })[] = [], combined: TankFigures[] = [], comparisons: TankComparison[] = [];
  let startedAt: number | null = null, endedAt: number | null = null;
  let credits = 0, total = 0, totalAssist = 0, fullCount = 0;
  const tanks = [...groups].map(([key, rows]) => ({ key, name: rows[0].name })).sort((a, b) => a.name.localeCompare(b.name));
  for (const [key, rows] of groups) {
    for (const row of rows) {
      startedAt = Math.min(startedAt ?? row.first, row.first);
      endedAt = Math.max(endedAt ?? row.end, row.end);
    }
    if (tankKey && key !== tankKey) continue;
    const exact = rows.find(row => row.exact);
    const count = rows.reduce((sum, row) => sum + row.total, 0);
    total += count;
    fullCount += exact?.total ?? 0;
    if (library) continue;
    let id = rows.find(row => row.tankId)?.tankId ?? resolveTankId(key, rows[0].name);
    const ambiguous = rows.some(row => row.ambiguous || (row.tankId != null && row.tankId !== id));
    const totals = sumBattles([]);
    for (const row of rows) addTotals(totals, row);
    if (!ambiguous && totals.battles < count) {
      // A grouped counter delta can't be split between arbitrary maps, days or sessions.
      for (const gap of findGaps(accountId, key, id, false, window.region)) {
        if (gap.pending.every(b => b.playedAt >= first && b.playedAt <= last &&
            (mapName == null || b.mapName === mapName))) {
          id ??= gap.tankId;
          addTotals(totals, gap.stats);
        }
      }
    }
    totalAssist += totals.assist;
    combined.push({ totals, expected: !ambiguous && id ? expForTank(id) : undefined });
    if (exact) {
      // Match the WN8 lab and Tanks. Only the full reports determine the
      // vehicle for this sample, never an estimate with a conflicting ID.
      const reportId = exact.ambiguous ? undefined : exact.tankId ?? resolveTankId(key, exact.name);
      credits += exact.credits;
      reports.push({ key, totals: exact, expected: reportId ? expForTank(reportId) : undefined });
      if (history) {
        const earlier = previous?.(key) ?? [];
        history.prior.set(key, earlier);
        if (exact.total * 3 < count * 2) history.sparseTanks.add(key);
        comparisons.push(comparison(exact, earlier));
      }
    }
  }
  return {
    tanks, startedAt, endedAt, total, comparisons, fullCount, totalAssist,
    perTank: reports, reports: sessionFigures(reports, credits), combined: sessionFigures(combined, credits),
  };
}

function sessionInsights(window: ReviewWindow, query: SessionQuery, history: ReviewHistory, total: number) {
  const { where, params } = matchWindow(window, query.tankKey, true);
  const games = getDb().prepare(`
    SELECT ${METRICS}, id, tank_id AS tankId, tank_key AS tankKey, tank_name AS tankName, map_name AS mapName,
           result, spotted, dropped_capture AS droppedCapture, damage_blocked AS damageBlocked
    FROM battles WHERE ${where} ORDER BY played_at, id
  `).all(...params) as (Sample & { tankId?: number })[];
  for (const b of games) {
    const vehicle = getVehicle(b.tankId ?? resolveTankId(b.tankKey, b.tankName));
    b.tankType = vehicle?.type;
    b.tier = vehicle?.tier;
    b.tankName = b.tankName.replace(/ v\d+$/, '');
  }
  const findings = analyzeReports(games, history.prior, {
    sparseTanks: history.sparseTanks,
    first: window.first, total, session: query.period === 'last' || query.sessionStart != null,
  });
  const previews = findings.map((f, index) => f.evidenceIds.slice(0, index === 0 ? 3 : 1));
  const unique = [...new Set(previews.flat())];
  const reports = new Map(getEvidence(window.accountId, unique, window.region).map(b => [b.id, enrichBattle(b)]));
  return findings.map((f, index) => ({ ...f, evidence: previews[index].flatMap(id => reports.get(id) ?? []) }));
}

// Subtract a single row from its tank's exact counters and re-evaluate the
// nonlinear rating, including the change in expected values. The difference
// between displayed averages stays consistent even on rounding boundaries.
function lastChange(groups: (TankFigures & { key: string })[], current: SessionFigures, latest: BattleRecord) {
  const rated = groups.some(group => group.key === latest.tankKey && group.expected);
  const preceding = groups.map(group => {
    if (group.key !== latest.tankKey) return group;
    const totals = sumBattles([]);
    addTotals(totals, group.totals);
    addTotals(totals, sumBattles([latest]), -1);
    return { totals, expected: group.expected };
  });
  const previous = sessionFigures(preceding, 0);
  return {
    damage: current.avgDamage - previous.avgDamage,
    assist: current.avgAssist - previous.avgAssist,
    wn8: !rated || latest.wn8 == null || current.wn8 == null || previous.wn8 == null ? null : current.wn8 - previous.wn8,
  };
}

export function getSessionReview(accountId: number, query: SessionQuery, now = new Date(), region?: string): SessionReview {
  const expectedAt = getExpectedStatus();
  const window = reviewWindow(accountId, query, now, region);
  const history: ReviewHistory = { prior: new Map(), sparseTanks: new Set() };
  const { fullCount, totalAssist: _, perTank, ...summary } = summarize(window, query.tankKey, history);
  // All-time and drill-progress queries retain their bounded SQL summaries.
  const insights = !window.library && !query.fromMs && window.first > 0 && fullCount
    ? sessionInsights(window, query, history, summary.total) : undefined;
  const count = query.reportsOnly ? fullCount : summary.total;
  if (query.sort === 'wn8' || query.sort === 'wnx') registerRatingSort(query.sort);
  const earlyDeaths = summary.comparisons.reduce((sum, tank) => sum + tank.recent.earlyDeaths, 0);
  const logCount = query.earlyOnly && !window.library ? earlyDeaths : count;
  const { rows, offset } = getReviewPage(window, query, logCount);
  const chart = window.library ? [] : getReviewPage(window, {
    period: query.period, tankKey: query.tankKey, reportsOnly: query.reportsOnly, limit: 30,
  }, count).rows.reverse().map(enrichBattle);
  const latest = chart.at(-1);
  const delta = query.period === 'last' && latest && fullCount >= 2 && fullCount === count
    ? lastChange(perTank, summary.reports, latest) : undefined;
  return { ...summary, expectedAt, insights, lastChange: delta, count, earlyDeaths, rows: rows.map(enrichBattle), offset, chart };
}

export function getSessions(accountId: number, limit = 20, now = Date.now(), region?: string): SessionSummary[] {
  // Counter windows span sessions. Reconcile a vehicle only once per history
  // request and test each window against the current session independently.
  const cache = new Map<string, ReturnType<typeof gapsForTank>>();
  const findGaps = (owner: number, key: string, id?: number) => {
    const cacheKey = `${id}:${key}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;
    const gaps = gapsForTank(owner, key, id, false, region);
    cache.set(cacheKey, gaps);
    return gaps;
  };
  return sessionWindows(accountId, limit, now, undefined, region).map(window => {
    const { combined, total, reports, totalAssist, endedAt } = summarize(window, undefined, undefined, findGaps);
    const { battles, wins, losses, draws, winRate, wn8, wnx, rated, avgDamage,
      totalDamage, totalFrags, totalSpotted, totalDropped } = combined;
    return {
      sessionNum: window.first, startedAt: window.first, endedAt: endedAt ?? window.last, total,
      reports: reports.battles, battles, wins, losses, draws, winRate, wn8, wnx, rated, avgDamage,
      avgKills: combined.avgFrags, netCredits: reports.totalNetCredits,
      totalDamage, totalFrags, totalSpotted, totalDropped, totalAssist,
    };
  });
}
