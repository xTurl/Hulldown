import { translator, type Language } from '../../shared/i18n';
import { earlyExit, validLifetime } from '../../shared/utils/training';
import type {
  BattleRecord, SessionFigures, SessionQuery, SessionReview, SessionSummary, SessionTank, TankComparison, TrainingStats,
} from '../../shared/types';
import { calculateWn8, validExpected } from '../../shared/utils/wn8';
import { calculateWnx } from '../../shared/utils/wnx';
import { includesEstimatedWnx, reportWnx, STUN_SAMPLE, type StunSample } from './wnx-reports';
import { wnxForTank, wnxUpdatedAt } from './wnx-data';
import { getDb } from './db';
import { addTotals, emptyTotals, sumBattles, type Totals } from './battle-totals';
import { gapsForTank } from './dossier';
import { analyzeReports, type HistoryRow, type Sample } from '../coach/insights';
import { sessionForm } from '../coach/session-form';
import { getEvidence, getReplayEvidence, getReviewPage } from './repos/battles-repo';
import {
  EARLY_DEATH, EXACT, LIBRARY_TANK, MULTI_VEHICLE_KEY, REGION_MATCH, matchWindow, reviewWindow, sessionWindows, VALID_LIFETIME, type ReviewWindow,
} from './review-window';
import { sessionFigures, type TankFigures } from './session-report';
import { expForTank, getExpectedStatus, getVehicle, needsStun, resolveTankId } from './wg-data';

type Rating = 'wn8' | 'wnx';
type Inputs = Pick<BattleRecord, 'bonusType' | 'result' | 'damage' | 'kills' | 'spotted' | 'droppedCapture' | 'assist' | 'stunAssist'>;

function rating(metric: Rating, b: Inputs, tankId?: number) {
  if (b.bonusType !== 1 || b.result === 'incomplete' || !tankId) return undefined;
  if (metric === 'wnx') {
    const stun = needsStun(tankId) ? b.stunAssist : 0;
    if (stun == null) return undefined;
    return calculateWnx({ ...b, battles: 1, assist: b.assist + stun }, wnxForTank(tankId)) ?? undefined;
  }
  const expected = expForTank(tankId);
  if (!expected) return undefined;
  const stats = {
    battles: 1, wins: Number(b.result === 'win'), damage_dealt: b.damage,
    frags: b.kills, spotted: b.spotted, dropped_capture_points: b.droppedCapture,
  };
  return calculateWn8(stats, expected);
}

// SQLite only evaluates this callback for an explicit sort on a derived metric.
// The same calculation powers the visible values. NULLs are always sorted last.
function registerRatingSort(metric: Rating) {
  getDb().function(`battle_${metric}`, (
    id: number | null, key: string, name: string, bonusType: number, result: BattleRecord['result'],
    damage: number, kills: number, spotted: number, droppedCapture: number, assist: number, stunAssist: number | null,
  ) => rating(metric, { bonusType, result, damage, kills, spotted, droppedCapture, assist, stunAssist },
    id ?? resolveTankId(key, name)) ?? null);
}

export function enrichBattle(b: BattleRecord): BattleRecord {
  if ((b.vehicleCount ?? 1) > 1) return { ...b, tankId: undefined, tankKey: MULTI_VEHICLE_KEY };
  const tankId = b.tankId ?? resolveTankId(b.tankKey, b.tankName);
  const vehicle = getVehicle(tankId);
  return {
    ...b, tankId, tankName: b.tankName.replace(/ v\d+$/, ''),
    tankType: vehicle?.type, tankTier: vehicle?.tier, tankIsPremium: vehicle?.is_premium,
    wn8: rating('wn8', b, tankId), wnx: rating('wnx', b, tankId),
    wnxFallback: wnxForTank(tankId)?.fallback,
  };
}

interface Group extends Totals, StunSample {
  key: string; name: string; tankId: number | null; ambiguous: number; exact: number;
  first: number; end: number; total: number; credits: number;
  lastPlayed: number; xp: number; marked: number; bestMastery: number;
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
           MAX(played_at) AS lastPlayed, SUM(xp) AS xp, MAX(marks_on_gun BETWEEN 1 AND 3) AS marked,
           MAX(CASE WHEN mark_of_mastery BETWEEN 1 AND 4 THEN mark_of_mastery ELSE 0 END) AS bestMastery,
           COUNT(*) AS total, SUM(result != 'incomplete') AS battles,
           SUM(result = 'win') AS wins, SUM(result = 'loss') AS losses, SUM(result = 'draw') AS draws,
           SUM(CASE WHEN result != 'incomplete' THEN survived ELSE 0 END) AS survived,
           SUM(CASE WHEN result != 'incomplete' THEN damage ELSE 0 END) AS damage,
           SUM(CASE WHEN result != 'incomplete' THEN kills ELSE 0 END) AS kills,
           SUM(CASE WHEN result != 'incomplete' THEN spotted ELSE 0 END) AS spotted,
           SUM(CASE WHEN result != 'incomplete' THEN assist ELSE 0 END) AS assist,
           SUM(CASE WHEN result != 'incomplete' THEN dropped_capture ELSE 0 END) AS dropped,
           ${STUN_SAMPLE}, SUM(net_credits) AS credits, SUM(${EARLY_DEATH}) AS earlyDeaths,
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
    battles: stats.battles, totalDamage: stats.damage,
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
    WHERE account_id = ? AND tank_key = ? AND played_at < ? AND bonus_type = 1 AND vehicle_count = 1 AND ${EXACT} AND ${REGION_MATCH}
      AND (tank_id IS NULL OR tank_id = ?)
    ORDER BY played_at DESC, id DESC LIMIT 30
  `);
  return (key: string, tankId?: number) => statement.all(accountId, key, first, region ?? null, tankId ?? null) as (HistoryRow & { kills: number })[];
}

function comparison(exact: Group, previous: (HistoryRow & { kills: number })[]): TankComparison {
  const { key, name } = exact;
  const totals = { battles: previous.length, damage: 0, assist: 0, kills: 0, survived: 0 };
  let valid = 0, early = 0;
  for (const b of previous) {
    totals.damage += b.damage;
    totals.assist += b.assist;
    totals.kills += b.kills;
    totals.survived += Number(b.survived);
    if (validLifetime(b)) valid++;
    if (earlyExit(b)) early++;
  }
  return {
    key, name, recent: trainingStats(exact, exact.validLifetime, exact.earlyDeaths),
    baseline: trainingStats(totals, valid, early),
  };
}

interface ReviewHistory {
  counterGroups: Map<number, NonNullable<BattleRecord['counterGroup']>>;
  prior: Map<string, HistoryRow[]>;
  sparseTanks: Set<string>;
}

function rememberGroup(history: ReviewHistory, gap: ReturnType<typeof gapsForTank>[number], included: boolean) {
  if (gap.pending.length < 2) return;
  const { wins, losses, draws, damage, assist, kills } = gap.stats;
  const group = {
    source: gap.source, count: gap.pending.length, included, wins, losses, draws, damage, assist, kills,
    first: gap.pending[0].playedAt, last: gap.pending.at(-1)!.playedAt,
  };
  for (const battle of gap.pending) history.counterGroups.set(battle.id, group);
}

function sessionTank(rows: Group[], tankId: number | undefined, sample: TankFigures, wnxEstimated: boolean): SessionTank {
  const report = rows.find(row => row.exact);
  const { key, name } = report ?? rows[0];
  const vehicle = getVehicle(tankId);
  const { battles, wins, losses, draws, avgDamage, avgAssist, wnx, wnxRated, wnxFallback } = sessionFigures([sample], 0);
  return {
    key, name: name.replace(/ v\d+$/, ''), tankId, tier: vehicle?.tier, type: vehicle?.type,
    bestMastery: report?.bestMastery ?? 0,
    starts: rows.reduce((sum, row) => sum + row.total, 0), lastPlayed: Math.max(...rows.map(row => row.lastPlayed)),
    battles, wins, losses, draws, avgDamage, avgAssist, wnx, wnxRated, wnxFallback, wnxEstimated,
  };
}

function summarize(window: ReviewWindow, filter?: SessionQuery, history?: ReviewHistory, findGaps = gapsForTank) {
  const previous = history && window.first > 0 ? priorReports(window) : undefined;
  const { accountId, first, last, mapName, library } = window;
  const groups = groupsInWindow(window);
  const sessionTanks: SessionTank[] | undefined = history && !library ? [] : undefined;
  const reports: (TankFigures & { key: string })[] = [], combined: TankFigures[] = [], comparisons: TankComparison[] = [];
  let startedAt: number | null = null, endedAt: number | null = null;
  let credits = 0, totalXp = 0, markedTanks = 0, total = 0, totalAssist = 0, fullCount = 0;
  let wn8Estimated = false, wnxEstimated = false;
  for (const [key, rows] of groups) {
    const selected = !filter?.tankKey || key === filter.tankKey;
    if (!selected && !sessionTanks) continue;
    const exact = rows.find(row => row.exact);
    const count = rows.reduce((sum, row) => sum + row.total, 0);
    if (selected) {
      // Narrow the displayed dates only. Keep the whole window for prior
      // reports, the scope switch and indivisible counter deltas.
      for (const row of rows) {
        if (filter?.reportsOnly && !row.exact) continue;
        startedAt = Math.min(startedAt ?? row.first, row.first);
        endedAt = Math.max(endedAt ?? row.end, row.end);
      }
      total += count;
      fullCount += exact?.total ?? 0;
    }
    if (library) continue;
    // The full-report strip never needs counter gaps for unselected vehicles.
    const reportId = exact && !exact.ambiguous ? exact.tankId ?? resolveTankId(key, exact.name) : undefined;
    const full = exact && history ? {
      key, totals: exact, ...reportWnx(reportId, exact), expected: reportId ? expForTank(reportId) : undefined,
    } : undefined;
    if (filter?.reportsOnly) {
      if (exact && full) sessionTanks?.push(sessionTank([exact], reportId, full, false));
      if (!selected) continue;
    }
    let id = rows.find(row => row.tankId)?.tankId ?? resolveTankId(key, rows[0].name);
    const ambiguous = rows.some(row => row.ambiguous || (row.tankId != null && row.tankId !== id));
    const totals = emptyTotals();
    for (const row of rows) addTotals(totals, row);
    if (!ambiguous && totals.battles < count) {
      // A grouped counter delta can't be split between arbitrary maps, days or sessions.
      for (const gap of findGaps(accountId, key, id, false, window.region)) {
        const included = gap.pending.every(b => b.playedAt >= first && b.playedAt <= last &&
          (mapName == null || b.mapName === mapName));
        if (selected && history) rememberGroup(history, gap, included);
        if (included) {
          id ??= gap.tankId;
          addTotals(totals, gap.stats);
        }
      }
    }
    const combinedId = ambiguous ? undefined : id;
    const wnx = reportWnx(combinedId, exact);
    const estimated = includesEstimatedWnx(wnx, totals.battles - (exact?.total ?? 0));
    const all = { totals, expected: combinedId ? expForTank(combinedId) : undefined, ...wnx };
    if (!filter?.reportsOnly) sessionTanks?.push(sessionTank(rows, combinedId, all, estimated));
    if (!selected) continue;
    totalAssist += totals.assist;
    wn8Estimated ||= totals.battles > (exact?.total ?? 0) && validExpected(all.expected);
    wnxEstimated ||= estimated;
    combined.push(all);
    if (exact) {
      credits += exact.credits;
      totalXp += exact.xp;
      markedTanks += exact.marked;
    }
    if (exact && full && history) {
      reports.push(full);
      const earlier = exact.ambiguous ? [] : previous?.(key, reportId) ?? [];
      history.prior.set(key, earlier);
      if (exact.total * 3 < count * 2) history.sparseTanks.add(key);
      comparisons.push(comparison(exact, earlier));
    }
  }
  return {
    groups, startedAt, endedAt, total, comparisons, fullCount, totalAssist, wn8Estimated, wnxEstimated, totalXp, markedTanks,
    sessionTanks: sessionTanks?.sort((a, b) => b.lastPlayed - a.lastPlayed),
    perTank: reports, combined: sessionFigures(combined, credits),
  };
}

function sessionInsights(window: ReviewWindow, query: SessionQuery, history: ReviewHistory, total: number, language: Language) {
  const { where, params } = matchWindow(window, query.tankKey, true);
  const games = getDb().prepare(`
    SELECT ${METRICS}, id, source, tank_id AS tankId, tank_key AS tankKey, tank_name AS tankName, map_name AS mapName,
           result, spotted, dropped_capture AS droppedCapture, damage_blocked AS damageBlocked
    FROM battles WHERE ${where} ORDER BY played_at, id
  `).all(...params) as (Sample & Pick<BattleRecord, 'source'> & { tankId?: number })[];
  for (const b of games) {
    const vehicle = getVehicle(b.tankId ?? resolveTankId(b.tankKey, b.tankName));
    b.tankType = vehicle?.type;
    b.tier = vehicle?.tier;
    b.tankName = b.tankName.replace(/ v\d+$/, '');
  }
  const findings = analyzeReports(games, history.prior, {
    language, sparseTanks: history.sparseTanks,
    first: window.first, total, session: query.period === 'last' || query.sessionStart != null,
  });
  const previews = findings.map((f, index) => f.evidenceIds.slice(0, index === 0 ? 3 : 1));
  const unique = [...new Set(previews.flat())];
  const reports = new Map(getEvidence(window.accountId, unique, window.region).map(b => [b.id, enrichBattle(b)]));
  const insights = findings.map((f, index) => ({ ...f, evidence: previews[index].flatMap(id => reports.get(id) ?? []) }));
  if ((query.period !== 'last' && !query.sessionStart) || query.mapName || games.length < 8) return { insights };
  const subset = [...Map.groupBy(games, b => JSON.stringify([b.tankKey, b.battleType])).values()]
    .flatMap(rows => rows.length < 8 ? [] : rows.slice(-24));
  return { insights, form: sessionForm(games, history.sparseTanks, getReplayEvidence(window.accountId, subset, window.region)) };
}

// Subtract a single row from its tank's exact counters and re-evaluate the
// nonlinear rating, including the change in expected values. The difference
// between displayed averages stays consistent even on rounding boundaries.
function lastChange(groups: (TankFigures & { key: string })[], current: SessionFigures, latest: BattleRecord) {
  const rated = groups.some(group => group.key === latest.tankKey && group.expected);
  const preceding = groups.map(group => {
    if (group.key !== latest.tankKey) return group;
    const totals = emptyTotals();
    addTotals(totals, group.totals);
    addTotals(totals, sumBattles([latest]), -1);
    const wnxTotals = group.wnxTotals;
    if (!wnxTotals || latest.stunAssist == null || latest.wnx == null) return { ...group, totals };
    return { ...group, totals, wnxTotals: {
      battles: wnxTotals.battles - 1, damage: wnxTotals.damage - latest.damage,
      assist: wnxTotals.assist - latest.assist - latest.stunAssist,
      kills: wnxTotals.kills - latest.kills, spotted: wnxTotals.spotted - latest.spotted,
    } };
  });
  const previous = sessionFigures(preceding, 0);
  return {
    damage: current.avgDamage - previous.avgDamage,
    assist: current.avgAssist - previous.avgAssist,
    ...(latest.wnx != null && previous.wnx != null && current.wnx != null &&
      groups.some(group => group.key === latest.tankKey && group.wnxExpected)
      ? { wnx: current.wnx - previous.wnx } : {}),
    wn8: !rated || latest.wn8 == null || current.wn8 == null || previous.wn8 == null ? null : current.wn8 - previous.wn8,
  };
}

const CHART_LIMIT = 30;

function reviewRows(window: ReviewWindow, query: SessionQuery, count: number, logCount: number) {
  // With the default order the first log page and the chart share a prefix.
  // Read and rate it once. Custom log filters must never narrow the chart.
  const limit = query.limit ?? 10;
  if (!window.library && !query.earlyOnly && !query.offset && query.anchorId == null &&
      !query.ascending && (!query.sort || query.sort === 'playedAt')) {
    const page = getReviewPage(window, { ...query, limit: Math.max(limit, CHART_LIMIT) }, count);
    const latest = page.rows.map(enrichBattle);
    return { rows: latest.slice(0, limit), offset: page.offset, chart: latest.slice(0, CHART_LIMIT).reverse() };
  }
  const { rows, offset } = getReviewPage(window, query, logCount);
  const chart = window.library ? [] : getReviewPage(window, {
    period: query.period, tankKey: query.tankKey, reportsOnly: query.reportsOnly, limit: CHART_LIMIT,
  }, count).rows.reverse().map(enrichBattle);
  return { rows: rows.map(enrichBattle), offset, chart };
}

export function getSessionReview(accountId: number, query: SessionQuery, now = new Date(), region?: string, language: Language = 'en'): SessionReview {
  const expectedAt = getExpectedStatus();
  const window = reviewWindow(accountId, query, now, region);
  const history: ReviewHistory = { counterGroups: new Map(), prior: new Map(), sparseTanks: new Set() };
  const { groups, fullCount, totalAssist: _, perTank, ...summary } = summarize(window, query, history);
  // Only a detailed review needs the vehicle picker and separate report ratings.
  const tanks = [...groups].map(([key, rows]) => {
    const name = rows[0].name;
    const id = rows.find(row => row.tankId)?.tankId ?? resolveTankId(key, name);
    const tankId = key === MULTI_VEHICLE_KEY || rows.some(row => row.ambiguous || (row.tankId != null && row.tankId !== id))
      ? undefined : id;
    const vehicle = getVehicle(tankId);
    return { key, name, starts: rows.reduce((sum, row) => sum + row.total, 0), tankId, tier: vehicle?.tier, type: vehicle?.type };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const reports = sessionFigures(perTank, summary.combined.totalNetCredits);
  // All-time and drill-progress queries retain their bounded SQL summaries.
  const analysis = !window.library && !query.fromMs && window.first > 0 && fullCount
    ? sessionInsights(window, query, history, summary.total, language) : undefined;
  const count = query.reportsOnly ? fullCount : summary.total;
  if (query.sort === 'wn8' || query.sort === 'wnx') registerRatingSort(query.sort);
  if (query.sort === 'mapName') getDb().function('battle_map_name', translator(language).mapName);
  const earlyDeaths = summary.comparisons.reduce((sum, tank) => sum + tank.recent.earlyDeaths, 0);
  const logCount = query.earlyOnly && !window.library ? earlyDeaths : count;
  const { rows, offset, chart } = reviewRows(window, query, count, logCount);
  // Keep optional counters separate from verified replay fields. Only load
  // snapshots for estimated vehicles actually visible on this page.
  const estimates = [...rows, ...chart].filter(b => b.statsEstimated && b.source === 'dossier');
  for (const [key, id] of new Map(estimates.map(b => [b.tankKey, b.tankId]))) {
    for (const gap of gapsForTank(accountId, key, id, true, region)) {
      if (!gap.details || gap.source !== 'dossier' || gap.pending.length !== 1) continue;
      for (const battle of estimates) {
        if (battle.id === gap.pending[0].id) battle.counterDetails = gap.details;
      }
    }
  }
  if (window.library) {
    // All modes has no combined score. Only look up missing Random results on this page.
    const missing = rows.filter(b => b.result === 'incomplete' && b.bonusType === 1);
    for (const [key, id] of new Map(missing.map(b => [b.tankKey, b.tankId]))) {
      for (const gap of gapsForTank(accountId, key, id, false, region)) rememberGroup(history, gap, false);
    }
  }
  if (history.counterGroups.size) {
    for (const row of [...rows, ...chart]) {
      const group = history.counterGroups.get(row.id);
      if (group && row.result === 'incomplete') row.counterGroup = group;
    }
  }
  const latest = chart.at(-1);
  const delta = query.period === 'last' && latest && fullCount >= 2 && fullCount === count
    ? lastChange(perTank, reports, latest) : undefined;
  return { tanks, ...summary, reports, expectedAt, wnxUpdatedAt: wnxUpdatedAt(), ...analysis, lastChange: delta, count, earlyDeaths, rows, offset, chart };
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
    const { combined, total, fullCount, totalAssist, endedAt, wn8Estimated, wnxEstimated } = summarize(window, undefined, undefined, findGaps);
    const { battles, wins, losses, draws, winRate, wn8, wnx, rated, wnxRated, wnxFallback, avgDamage,
      totalDamage, totalFrags, totalSpotted, totalDropped } = combined;
    return {
      sessionNum: window.first, startedAt: window.first, endedAt: endedAt ?? window.last, total,
      reports: fullCount, battles, wins, losses, draws, winRate, wn8, wnx, rated, wnxRated, wnxFallback, wn8Estimated, wnxEstimated, avgDamage,
      avgKills: combined.avgFrags, netCredits: combined.totalNetCredits,
      totalDamage, totalFrags, totalSpotted, totalDropped, totalAssist,
    };
  });
}
