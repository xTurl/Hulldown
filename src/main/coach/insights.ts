import type { BattleRecord } from '../../shared/types';
import type { CoachInsight } from '../../shared/types/insights';
import { DAY } from '../../shared/utils/time';

// A deliberately small projection. No cache, Electron, clock or database in the evaluator.
export type HistoryRow = Pick<BattleRecord,
  'playedAt' | 'battleType' | 'damage' | 'assist' | 'duration' | 'lifeTime' | 'shots' | 'hits' | 'pens'> & {
  survived: boolean | number;
};
export type Sample = HistoryRow & Pick<BattleRecord, 'id' | 'tankKey' | 'tankName' | 'tankType' |
  'mapName' | 'result' | 'spotted' | 'droppedCapture' | 'damageBlocked'> & { tier?: number };
type Direction = CoachInsight['direction'];
type Metric = Exclude<CoachInsight['kind'], 'opening'> | 'lifeTime';
type Finding = Omit<CoachInsight, 'evidence'>;
interface Ranked extends Finding { score: number }
interface Group {
  games: Sample[];
  prior: HistoryRow[];
}
interface Context {
  first: number;
  total: number;
  session: boolean;
  sparseTanks?: Set<string>;
}

const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const num = (value: number) => fmt.format(value);
const timed = (b: HistoryRow) => b.lifeTime > 0 && b.lifeTime <= b.duration;
const early = (b: HistoryRow) => !b.survived && b.lifeTime < 120;
export const directFire = (b: Pick<Sample, 'tankType'>) => ['lightTank', 'heavyTank', 'mediumTank', 'AT-SPG'].includes(b.tankType ?? '');
const fired = (b: HistoryRow) => b.shots >= b.hits && b.hits >= b.pens && b.pens >= 0;
const total = (rows: HistoryRow[], key: 'damage' | 'assist' | 'lifeTime' | 'shots' | 'hits' | 'pens' | 'duration') =>
  rows.reduce((sum, b) => sum + b[key], 0);
const average = (rows: HistoryRow[], key: 'damage' | 'assist' | 'lifeTime' | 'duration') =>
  total(rows, key) / rows.length;
const ids = (games: Sample[]) => games.map(b => b.id);
const time = (seconds: number) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

function groupBy<T>(rows: T[], key: (b: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  return groups;
}

const tips = {
  opening: 'Before your first shot, pick a route back to cover. Rejoin the fight from a safer angle after reloading.',
  accuracy: 'Stop before firing from cover. Let the reticle settle and count your direct hits.',
  penetration: 'Check the penetration marker before committing. Look for a flatter plate or a side shot.',
  damage: 'Between reloads, check the minimap for a second firing lane you can reach from cover.',
  assist: 'Before lighting or tracking a target, check that an ally has a clear shot at it.',
  lifeTime: 'Check your escape route before each peek. Keep a firing lane open while you reload.',
};
const label = {
  accuracy: 'direct hits', penetration: 'penetrations', lifeTime: 'time alive', damage: 'damage', assist: 'assist',
};
const floor = { damage: 150, assist: 100, lifeTime: 45, accuracy: 12, penetration: 12 };
const titles = {
  damage: ['Find one more shot', 'Keep the damage up'],
  assist: ['Set up allied shots', 'Build on your assists'],
  accuracy: ['Settle before firing', 'Keep landing your shots'],
  penetration: ['Check the angle', 'Repeat your shot selection'],
};

export function eligible(b: HistoryRow, metric: Metric): boolean {
  if (metric === 'lifeTime') return timed(b);
  if (metric === 'accuracy') return fired(b) && b.shots >= 5;
  if (metric === 'penetration') return fired(b) && b.hits >= 4;
  return true;
}
function individual(b: HistoryRow, metric: Metric) {
  if (metric === 'accuracy') return 100 * b.hits / b.shots;
  if (metric === 'penetration') return 100 * b.pens / b.hits;
  return b[metric];
}
function value(rows: HistoryRow[], metric: Metric): number {
  if (metric === 'accuracy') return 100 * total(rows, 'hits') / total(rows, 'shots');
  if (metric === 'penetration') return 100 * total(rows, 'pens') / total(rows, 'hits');
  return average(rows, metric);
}
function display(rows: HistoryRow[], metric: Metric) {
  if (metric === 'accuracy') return `${total(rows, 'hits')}/${total(rows, 'shots')} (${num(value(rows, metric))}%)`;
  if (metric === 'penetration') return `${total(rows, 'pens')}/${total(rows, 'hits')} (${num(value(rows, metric))}%)`;
  return metric === 'lifeTime' ? time(value(rows, metric)) : num(value(rows, metric));
}
function median(rows: HistoryRow[], metric: Metric) {
  const sorted = rows.map(b => individual(b, metric)).sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

// Rank by practical size, independent repetitions and usable sample size. This is
// an ordering heuristic, never a confidence percentage or a causal estimate.
function weight(effect: number, current: number, reference: number, repeat: number) {
  return Math.min(3, effect) * Math.min(1, current / 8) * Math.min(1, reference / 10) * Math.min(1, repeat / 4);
}

export function change(recent: HistoryRow[], prior: HistoryRow[], metric: Metric) {
  const now = value(recent, metric), before = value(prior, metric);
  const delta = now - before;
  const rate = metric === 'accuracy' || metric === 'penetration';
  const step = rate ? floor[metric] : Math.max(floor[metric], before * (metric === 'assist' ? .25 : .2));
  const effect = Math.abs(delta) / step;
  const reference = median(prior, metric);
  const sign = Math.sign(delta);
  const distances = recent.map(b => (individual(b, metric) - reference) * sign);
  // 55/75 and 46/75 hits differ by exactly 12 points. Binary ratios can land
  // a few ULPs below both the effect threshold and the repeat threshold.
  const tolerance = 1e-9;
  const repeats = distances.filter(d => d + tolerance >= step / 2).length;
  // A single huge game in either period can move the mean by itself.
  const changed = Math.abs(delta) + tolerance >= step && repeats > recent.length / 2;
  const direction: Direction = changed ? (delta > 0 ? 'up' : 'down') : 'steady';
  return {
    now, before, direction, reference, beyond: distances.filter(d => d > 0).length,
    score: changed ? weight(effect, recent.length, prior.length, repeats) : 0,
  };
}

function context(tank: Sample) {
  return { key: tank.tankKey, name: tank.tankName, canTrain: false, score: 0 };
}

function opening({ games, prior }: Group): Ranked | undefined {
  const recent = games.filter(timed), before = prior.filter(timed);
  if (recent.length < 4 || before.length < 5 || recent.length < .75 * games.length || before.length < .75 * prior.length) return;
  const lost = recent.filter(early), previous = before.filter(early);
  const rate = lost.length / recent.length, priorRate = previous.length / before.length;
  // Compare integer cross-products so e.g. 7/20 minus 4/20 meets the exact 15-point threshold.
  const shift = rate - priorRate;
  const large = 100 * Math.abs(lost.length * before.length - previous.length * recent.length) >= 15 * recent.length * before.length;
  const down = large && shift > 0 && rate >= .25 && lost.length >= 2;
  const up = large && shift < 0 && priorRate >= .25 && previous.length >= 2;
  const comparison = `Out before 2:00 in ${lost.length} of ${recent.length} timed battles, previously ${previous.length} of ${before.length}.`;
  const withTime = recent.filter(b => !early(b));
  const survivors = recent.filter(b => b.survived);
  const contribution = (rows: HistoryRow[]) => average(rows, 'damage') + average(rows, 'assist');
  const trade = up && contribution(games) < contribution(prior) * .8;
  const result = lost.length
    ? `Early exits · ${lost.filter(b => b.result === 'win').length}/${lost.length} won, ${num(average(lost, 'damage'))} average damage, ${time(average(lost, 'duration'))} average match length.`
    : '';
  const impact = survivors.length
    ? `In ${survivors.length === 1 ? 'the battle' : survivors.length + ' battles'} you survived, damage + assist averaged ${num(contribution(survivors))}.`
    : withTime.length ? `${num(contribution(withTime))} damage + assist on average after lasting 2:00.` : '';
  const coverage = recent.length < games.length || before.length < prior.length
    ? ` Timers available for ${recent.length}/${games.length} now and ${before.length}/${prior.length} before.` : '';
  return {
    ...context(games[0]), family: 'opening', kind: 'opening', target: 120,
    direction: down ? 'down' : up ? 'up' : 'steady',
    title: down ? 'Plan your retreat' : trade ? 'Longer life, less impact' : up ? 'Keep your escape route' : 'Opening check',
    reason: comparison + ` Damage averaged ${num(average(games, 'damage'))} vs ${num(average(prior, 'damage'))}.`,
    detail: [result, impact, trade ? 'Combined damage fell by over 20%.' : '',
      down || up ? `Early exits ${down ? 'rose' : 'fell'} ${decimal.format(Math.abs(shift) * 100)} percentage points (threshold 15).`
        : 'No clear shift in early exits.',
    ].filter(Boolean).join(' ') + coverage,
    instruction: tips.opening, canTrain: down || (up && !trade),
    score: down || up ? 1.6 * weight(Math.abs(shift) / .15, recent.length, before.length, down ? lost.length : previous.length) : 0,
    evidenceIds: ids((down ? lost : up ? withTime : recent).reverse()),
  };
}

function shootingText(rows: HistoryRow[]) {
  return `${total(rows, 'shots')} shots, ${total(rows, 'hits')} direct hits, ${total(rows, 'pens')} penetrations and ${num(total(rows, 'damage'))} damage.`;
}

function compare(group: Group, metric: Metric, family: 'vehicle' | 'shooting' | 'pace' | 'map'): Ranked | undefined {
  const recent = group.games.filter(b => eligible(b, metric));
  const prior = group.prior.filter(b => eligible(b, metric));
  const pace = family === 'pace', map = family === 'map';
  if (recent.length < 4 || prior.length < (pace ? 4 : 5)) return;
  if (recent.length < group.games.length * .6 || prior.length < group.prior.length * .6) return;
  if (metric === 'lifeTime' && Math.abs(average(recent, 'duration') / average(prior, 'duration') - 1) > .2) return;
  const tank = recent[0], shot = metric === 'accuracy' || metric === 'penetration';
  const { direction, beyond, reference, before, score } = change(recent, prior, metric);
  const up = direction === 'up', moved = direction !== 'steady';
  const kind = metric === 'lifeTime' ? 'opening' : metric;
  const target = kind === 'opening' ? 120 : Math.max(1, Math.round(before || median(recent, metric)));
  const repeated = moved
    ? `${beyond} of ${recent.length} games ${up ? 'above' : 'below'} your earlier median (${metric === 'lifeTime' ? time(reference) : decimal.format(reference) + (shot ? '%' : '')}).`
    : 'No consistent shift across games.';
  const skipped = group.games.length - recent.length + group.prior.length - prior.length;
  const quality = !skipped ? '' : ` ${skipped} reports excluded for ${shot ? 'too few or inconsistent shots' : 'missing or invalid timers'}.`;
  const figures = `${display(recent, metric)} ${shot ? '' : 'average '}${label[metric]} in ${recent.length} battles vs ${display(prior, metric)} in ${prior.length}`;
  const title = pace ? up ? 'Stronger finish' : moved ? 'Late-session dip' : 'A steady finish'
    : map ? `${tank.mapName} · ${label[metric]}` : moved && kind !== 'opening' ? titles[kind][Number(up)] : `Check your ${label[metric]}`;
  const reason = pace ? `Second half vs first · ${figures}.` : `${figures} ${map ? 'earlier across all maps' : 'earlier'}.`;
  const other = metric === 'damage' ? 'assist' : 'damage';
  const detail = shot ? shootingText(recent) : metric === 'lifeTime'
    ? `Matches lasted ${time(average(recent, 'duration'))} vs ${time(average(prior, 'duration'))} on average.`
    : `${num(average(recent, other))} average ${other} vs ${num(average(prior, other))} before.`;
  const byEffect = (a: Sample, b: Sample) => (individual(a, metric) - individual(b, metric)) * (up ? -1 : 1) || b.playedAt - a.playedAt;
  return {
    ...context(tank), family, kind, target, direction, title, reason,
    detail: `${detail} ${repeated}${quality}` + (!before && moved ? ' The target uses your current median.' : ''), instruction: tips[metric],
    score: score * (pace || map ? .75 : shot ? 1.2 : 1),
    canTrain: moved && !map && kind !== 'opening',
    evidenceIds: ids(recent.sort(byEffect)).concat(pace ? prior.flatMap(b => 'id' in b && typeof b.id === 'number' ? [b.id] : []) : []),
  };
}

function role(b: Sample): 'assist' | 'damage' {
  return b.tankType === 'lightTank' ? 'assist' : 'damage';
}

function roleContext(games: Sample[]) {
  const tank = games[0];
  const defense = games.reduce((sum, b) => sum + b.droppedCapture, 0);
  const spotted = games.reduce((sum, b) => sum + b.spotted, 0);
  const blocked = games.reduce((sum, b) => sum + b.damageBlocked, 0);
  return [
    tank.tankType === 'lightTank' ? `${spotted} spotted` : '',
    tank.tankType === 'heavyTank' && blocked ? `${num(blocked)} damage blocked` : '',
    defense ? `${defense} base capture points reset` : '',
  ].filter(Boolean).join(' · ');
}

function classes(groups: Group[]): Ranked[] {
  const names: Record<string, string> = {
    lightTank: 'Light tanks', heavyTank: 'Heavy tanks', mediumTank: 'Medium tanks', SPG: 'Artillery', 'AT-SPG': 'Tank destroyers',
  };
  const supported = groups.filter(g => g.games.length >= 4 && g.prior.length >= 5 && g.games[0].tier && g.games[0].tankType);
  const grouped = groupBy(supported, ({ games: [b] }) => JSON.stringify([b.tier, b.tankType, b.battleType]));
  const results: Ranked[] = [];
  for (const group of grouped.values()) {
    if (group.length < 2) continue;
    const games = group.flatMap(g => g.games), tank = games[0], metric = role(tank);
    // Compare each tank to itself, reweighting history by the current mix.
    const expected = group.reduce((sum, g) => sum + g.games.length * average(g.prior, metric), 0) / games.length;
    const comparisons = group.map(g => ({ ...g, ...change(g.games, g.prior, metric) })).sort((a, b) => b.score - a.score);
    const focus = comparisons[0], direction = comparisons.every(g => g.direction === focus.direction) ? focus.direction : 'steady';
    const extra = roleContext(games);
    results.push({
      ...context(focus.games[0]), family: 'class', kind: metric, target: Math.max(1, Math.round(focus.before)), direction,
      title: `Tier ${tank.tier} · ${names[tank.tankType!] ?? tank.tankType}`,
      reason: `${num(average(games, metric))} average ${metric} in ${games.length} battles vs ${num(expected)} for the same tank mix.`,
      detail: `${group.length} tanks, ${group.reduce((n, g) => n + g.prior.length, 0)} earlier reports. ` +
        (direction === 'steady' ? 'No consistent change across tanks.' : `Clearest shift on ${focus.games[0].tankName}.`) +
        (extra ? ` ${extra}.` : ''),
      evidenceIds: ids(games), instruction: tips[metric], score: direction === 'steady' ? 0 : focus.score * .8,
    });
  }
  return results;
}

function trend(group: Group, first: number): Ranked | undefined {
  // Local calendar boundaries keep the comparison stable across DST.
  const date = new Date(first);
  const since = (n: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - n).getTime();
  const week = since(7), month = since(30);
  const recent = group.prior.filter(b => b.playedAt >= week);
  const earlier = group.prior.filter(b => b.playedAt >= month && b.playedAt < week);
  if (group.games.length < 4 || recent.length < 5 || earlier.length < 5) return;
  const tank = group.games[0], metric = role(tank);
  const current = change(group.games, earlier, metric);
  const last = change(recent, earlier, metric);
  const recurring = current.direction === last.direction && current.direction !== 'steady';
  return {
    ...context(tank), family: 'trend', kind: metric, target: Math.max(1, Math.round(current.before)),
    title: recurring ? 'A shift that repeated' : 'No repeat yet',
    direction: recurring ? current.direction : 'steady',
    reason: `Average ${metric} · ${num(current.now)} now (${group.games.length}), ${num(last.now)} in the prior week (${recent.length}), ` +
      `${num(current.before)} earlier (${earlier.length}).`,
    detail: 'Up to 30 previous reports in 30 days. Both newer samples are compared with the oldest group.',
    instruction: tips[metric], score: recurring ? current.score * .9 : 0, evidenceIds: ids(group.games),
  };
}

function highlight(games: Sample[]): Ranked | undefined {
  const best = games.reduce((a, b) => a.damage + a.assist > b.damage + b.assist ? a : b);
  if (best.damage + best.assist <= 0) return;
  const metric = role(best);
  return {
    ...context(best), family: 'highlight', direction: 'observation', kind: metric, target: Math.max(1, best[metric]),
    title: best.result === 'loss' ? 'Worth revisiting in defeat' : 'A battle to replay',
    reason: `${best.mapName} · ${num(best.damage)} damage and ${num(best.assist)} assisted.`,
    detail: [`Highest combined result in ${games.length} full reports.`, roleContext([best])].filter(Boolean).join(' '),
    instruction: best.assist > best.damage ? 'Which target could your allies reach when you spotted or tracked it?'
      : 'Which shot could you take again without exposing your tank for a second hit?',
    evidenceIds: [best.id],
  };
}

/** Inputs are complete Random reports, ordered oldest to newest, and up to 30
 * strictly earlier local reports per tank. Never pass reconstructed results. */
export function analyzeReports(games: Sample[], history: Map<string, HistoryRow[]>, ctx: Context): Finding[] {
  if (!games.length) return [];
  const findings: Ranked[] = [];
  function add(candidate?: Ranked) {
    if (candidate) findings.push(candidate);
  }
  const half = Math.floor(games.length / 2);
  const first = new Set(games.slice(0, half));
  const last = new Set(games.slice(games.length - half));
  const groups: Group[] = [];
  for (const rows of groupBy(games, b => JSON.stringify([b.tankKey, b.battleType])).values()) {
    const tank = rows[0], metric = role(tank);
    const prior = (history.get(tank.tankKey) ?? []).filter(b =>
      b.battleType === tank.battleType && b.playedAt < ctx.first && b.playedAt >= ctx.first - 90 * DAY);
    const group = { games: rows, prior };
    groups.push(group);
    if (ctx.sparseTanks?.has(tank.tankKey)) continue;
    add(opening(group));
    const metrics: Metric[] = ['damage', 'assist'];
    if (directFire(tank)) metrics.push('accuracy', 'penetration');
    for (const measure of metrics) {
      add(compare(group, measure, measure === 'damage' || measure === 'assist' ? 'vehicle' : 'shooting'));
    }
    if (ctx.session && games.length >= 10) {
      const halves = { games: rows.filter(b => last.has(b)), prior: rows.filter(b => first.has(b)) };
      for (const measure of [...metrics, 'lifeTime'] as const) add(compare(halves, measure, 'pace'));
    }
    for (const [map, games] of groupBy(rows, b => b.mapName)) {
      if (map && games.length >= 4) add(compare({ games, prior }, metric, 'map'));
    }
    add(trend(group, ctx.first));
  }
  findings.push(...classes(groups.filter(g => !ctx.sparseTanks?.has(g.games[0].tankKey))));
  if (!findings.length) {
    const { games, prior } = groups.sort((a, b) =>
      Number(!!ctx.sparseTanks?.has(a.games[0].tankKey)) - Number(!!ctx.sparseTanks?.has(b.games[0].tankKey)) ||
      Number(b.prior.length >= 5) - Number(a.prior.length >= 5) ||
      b.games.length - a.games.length || b.games.at(-1)!.playedAt - a.games.at(-1)!.playedAt)[0];
    const tank = games.at(-1)!, metric = role(tank);
    const valid = games.filter(timed);
    const opening = valid.length ? ` Out before 2:00 in ${valid.filter(early).length} of ${valid.length} timed.` : '';
    const sparse = ctx.sparseTanks?.has(tank.tankKey);
    const history = prior.length >= 5 && !sparse;
    const size = `${games.length} ${games.length === 1 ? 'battle' : 'battles'}`;
    const reason = history
      ? `${num(average(games, metric))} average ${metric} in ${size} vs ${num(average(prior, metric))} in ${prior.length} earlier. Too few new reports for a pattern.`
      : `${num(average(games, 'damage'))} average damage and ${num(average(games, 'assist'))} assisted in ${size}.`;
    const question = tank.assist > tank.damage ? 'Which target could your allies reach when you spotted or tracked it?'
      : 'Which firing lane could you reach with cover nearby?';
    add({
      ...context(tank), family: 'vehicle', direction: 'observation',
      title: sparse ? 'Partial coverage' : history ? 'A quick comparison' : 'Build your reference',
      kind: metric, target: Math.max(1, Math.round(average(history ? prior : games, metric))),
      reason, detail: `${prior.length} earlier reports. A pattern needs four current and five earlier games in the same tank and mode.` + opening,
      instruction: sparse
        ? 'Open missing garage reports and scan again. Fewer than two thirds of starts on this tank have a full report.'
        : history ? `Review your last battle${tank.mapName ? ' on ' + tank.mapName : ''}. ${question}`
        : 'Keep recording full battles. Open the garage result if you left early.',
      evidenceIds: ids(games.slice().reverse()),
    });
  }
  add(highlight(games));

  const missing = ctx.total - games.length;
  const scope = missing > 0 ? ` ${missing} of ${ctx.total} starts lack full reports.` : '';
  const results: Finding[] = [], shown = new Set<string>();
  // With no repeatable shift, lead with a concrete game instead of a generic opening reminder.
  const highlightFirst = findings.some(f => f.direction === 'steady') && findings.every(f => !f.score);
  if (highlightFirst) {
    const best = findings.find(f => f.family === 'highlight');
    if (best) best.score = 1;
  }
  const byId = new Map(games.map(game => [game.id, game]));
  findings.sort((a, b) => Number(b.canTrain) - Number(a.canTrain) || b.score - a.score);
  for (const { score: _, ...finding } of findings) {
    const id = finding.family === 'shooting' || finding.family === 'vehicle' ? finding.kind : finding.family;
    if (shown.has(id)) continue;
    shown.add(id);
    const sample = byId.get(finding.evidenceIds[0]);
    const mode = sample?.battleType;
    const note = finding.family === 'highlight' ? '' : finding.family === 'pace' ? ` ${mode || 'Random'} · same tank in both halves.`
      : finding.family === 'trend' ? ` ${mode || 'Random'} · local history.`
      : ` ${mode || 'Random'} · local history within 90 days. Balance may have changed.`;
    finding.detail += note + scope;
    if (!sample?.tankType && finding.family !== 'highlight') finding.detail += ' Unknown class. Firing checks unavailable.';
    results.push(finding);
  }
  return results;
}
