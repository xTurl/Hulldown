import { romanTier } from '../../shared/utils/vehicles';
import { translator, type Language, type Message } from '../../shared/i18n';
import { earlyExit, OPENING_SECONDS, validLifetime, validShooting } from '../../shared/utils/training';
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
type ChangeMetric = Metric | 'combined';
type Finding = Omit<CoachInsight, 'evidence'>;
interface Ranked extends Finding { score: number }
interface Group {
  games: Sample[];
  prior: HistoryRow[];
}
interface Context {
  language?: Language;
  first: number;
  total: number;
  session: boolean;
  sparseTanks?: Set<string>;
}

export const directFire = (b: Pick<Sample, 'tankType'>) => ['lightTank', 'heavyTank', 'mediumTank', 'AT-SPG'].includes(b.tankType ?? '');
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

export const shootingTips = {
  accuracy: 'When firing from cover, stop and let the reticle settle before you shoot.',
  penetration: 'Check the penetration marker before firing. If it stays red, aim for a flatter plate or the side.',
};
const tips = {
  ...shootingTips,
  opening: 'Before your first shot, pick a route back to cover. Rejoin the fight from a safer angle after reloading.',
  damage: 'Between reloads, check the minimap for a second firing lane you can reach from cover.',
  assist: 'Before lighting or tracking a target, check that an ally has a clear shot at it.',
  lifeTime: 'Check your escape route before each peek. Keep a firing lane open while you reload.',
};
const label = {
  accuracy: 'Direct hit rate', penetration: 'Penetration rate', lifeTime: 'Time alive', damage: 'Damage', assist: 'Assist',
};
// Standalone metric names use the nominative in Polish, unlike units after a number.
const metricName = (text: Message, metric: Metric) => text(label[metric]).toLowerCase();
export const shootingThreshold = 12;
const floor = { damage: 150, combined: 150, assist: 100, lifeTime: 45, accuracy: shootingThreshold, penetration: shootingThreshold };
const titles = {
  damage: ['Find one more shot', 'Keep the damage up'],
  assist: ['Set up allied shots', 'Build on your assists'],
  accuracy: ['Settle before firing', 'Keep landing your shots'],
  penetration: ['Check the angle', 'Repeat your shot selection'],
};

export function eligible(b: HistoryRow, metric: Metric): boolean {
  if (metric === 'lifeTime') return validLifetime(b);
  if (metric === 'accuracy' || metric === 'penetration') return validShooting(b, metric);
  return true;
}
function individual(b: HistoryRow, metric: ChangeMetric) {
  if (metric === 'combined') return b.damage + b.assist;
  if (metric === 'accuracy') return 100 * b.hits / b.shots;
  if (metric === 'penetration') return 100 * b.pens / b.hits;
  return b[metric];
}
function value(rows: HistoryRow[], metric: ChangeMetric): number {
  if (metric === 'combined') return (total(rows, 'damage') + total(rows, 'assist')) / rows.length;
  if (metric === 'accuracy') return 100 * total(rows, 'hits') / total(rows, 'shots');
  if (metric === 'penetration') return 100 * total(rows, 'pens') / total(rows, 'hits');
  return average(rows, metric);
}
function display(text: Message, rows: HistoryRow[], metric: Metric) {
  if (metric === 'accuracy') return `${total(rows, 'hits')}/${total(rows, 'shots')} (${text.integer(value(rows, metric))}%)`;
  if (metric === 'penetration') return `${total(rows, 'pens')}/${total(rows, 'hits')} (${text.integer(value(rows, metric))}%)`;
  return metric === 'lifeTime' ? time(value(rows, metric)) : text.integer(value(rows, metric));
}
function median(rows: HistoryRow[], metric: ChangeMetric) {
  const sorted = rows.map(b => individual(b, metric)).sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

// Rank by practical size, independent repetitions and usable sample size. This is
// an ordering heuristic, never a confidence percentage or a causal estimate.
function weight(effect: number, current: number, reference: number, repeat: number) {
  return Math.min(3, effect) * Math.min(1, current / 8) * Math.min(1, reference / 10) * Math.min(1, repeat / 4);
}

export function change(recent: HistoryRow[], prior: HistoryRow[], metric: ChangeMetric) {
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

function opening(text: Message, { games, prior }: Group): Ranked | undefined {
  const recent = games.filter(validLifetime), before = prior.filter(validLifetime);
  if (recent.length < 4 || before.length < 5 || recent.length < .75 * games.length || before.length < .75 * prior.length) return;
  const lost = recent.filter(earlyExit), previous = before.filter(earlyExit);
  const rate = lost.length / recent.length, priorRate = previous.length / before.length;
  // Compare integer cross-products so e.g. 7/20 minus 4/20 meets the exact 15-point threshold.
  const shift = rate - priorRate;
  const large = 100 * Math.abs(lost.length * before.length - previous.length * recent.length) >= 15 * recent.length * before.length;
  const down = large && shift > 0 && rate >= .25 && lost.length >= 2;
  const up = large && shift < 0 && priorRate >= .25 && previous.length >= 2;
  const comparison = text('Out before 2:00 in {0} of {1} timed battles, previously {2} of {3}.', lost.length, recent.length, previous.length, before.length);
  const withTime = recent.filter(b => !earlyExit(b));
  const survivors = recent.filter(b => b.survived);
  const combined = (rows: HistoryRow[]) => average(rows, 'damage') + average(rows, 'assist');
  const trade = up && combined(games) < combined(prior) * .8;
  const result = lost.length
    ? text('Early exits · {0}/{1} won, {2} average damage, {3} average match length.', lost.filter(b => b.result === 'win').length, lost.length, text.integer(average(lost, 'damage')), time(average(lost, 'duration')))
    : '';
  const impact = survivors.length
    ? text('Battles survived · {0}. Average damage and assistance combined · {1}.', survivors.length, text.integer(combined(survivors)))
    : withTime.length ? text('{0} damage + assist on average after lasting 2:00.', text.integer(combined(withTime))) : '';
  const canTrain = down || (up && !trade);
  const coverage = recent.length < games.length || before.length < prior.length
    ? text(' Timers available for {0}/{1} now and {2}/{3} before.', recent.length, games.length, before.length, prior.length) : '';
  return {
    ...context(games[0]), family: 'opening', kind: 'opening', target: OPENING_SECONDS,
    direction: down ? 'down' : up ? 'up' : 'steady',
    title: down ? 'Plan your retreat' : trade ? 'Longer life, less impact' : up ? 'Keep your escape route' : 'First two minutes',
    reason: comparison + text(' Damage averaged {0} vs {1}.', text.integer(average(games, 'damage')), text.integer(average(prior, 'damage'))),
    detail: [canTrain || impact ? result : '', canTrain ? impact : '', trade ? text('Combined damage fell by over 20%.') : '',
      down || up ? text('Early exits {0} {1} percentage points (threshold 15).', text(down ? 'rose' : 'fell'), text.decimal(Math.abs(shift) * 100))
        : text('No clear shift in early exits.'),
    ].filter(Boolean).join(' ') + coverage,
    instruction: canTrain ? tips.opening : impact || result, canTrain,
    score: down || up ? 1.6 * weight(Math.abs(shift) / .15, recent.length, before.length, down ? lost.length : previous.length) : 0,
    evidenceIds: ids((down ? lost : up ? withTime : recent).reverse()),
  };
}

function shootingText(text: Message, rows: HistoryRow[]) {
  return text('{0} shots, {1} direct hits, {2} penetrations and {3} damage.', total(rows, 'shots'), total(rows, 'hits'), total(rows, 'pens'), text.integer(total(rows, 'damage')));
}

function compare(text: Message, group: Group, metric: Metric, family: 'vehicle' | 'shooting' | 'pace' | 'map'): Ranked | undefined {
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
  const target = kind === 'opening' ? OPENING_SECONDS : Math.max(1, Math.round(before || median(recent, metric)));
  const repeated = moved
    ? text('{0} of {1} games {2} your earlier median ({3}).', beyond, recent.length, text(up ? 'above' : 'below'), metric === 'lifeTime' ? time(reference) : text.decimal(reference) + (shot ? '%' : ''))
    : text('No consistent shift across games.');
  const skipped = group.games.length - recent.length + group.prior.length - prior.length;
  const quality = !skipped ? '' : text(' {0} reports excluded for {1}.', skipped, text(shot ? 'too few or inconsistent shots' : 'missing or invalid timers'));
  const figures = text('{0} {1}{2} in {3} battles vs {4} in {5}', display(text, recent, metric), shot ? '' : 'average ', metricName(text, metric), recent.length, display(text, prior, metric), prior.length);
  const title = pace ? up ? 'Stronger finish' : moved ? 'Late-session dip' : 'A steady finish'
    : map ? `${text.mapName(tank.mapName)} · ${metricName(text, metric)}` : moved && kind !== 'opening' ? titles[kind][Number(up)] : text(label[metric]);
  const reason = family === 'vehicle'
    ? text(metric === 'assist'
      ? 'Average assist was {0} over {1} battles, compared with {2} over the previous {3}.'
      : 'Average damage was {0} over {1} battles, compared with {2} over the previous {3}.',
    display(text, recent, metric), recent.length, display(text, prior, metric), prior.length)
    : pace ? text('Second half vs first · {0}.', figures) : `${figures} ${text(map ? 'earlier across all maps' : 'earlier')}.`;
  const other = metric === 'damage' ? 'assist' : 'damage';
  const detail = shot ? shootingText(text, recent) : metric === 'lifeTime'
    ? text('Matches lasted {0} vs {1} on average.', time(average(recent, 'duration')), time(average(prior, 'duration')))
    : text('{0} average {1} vs {2} before.', text.integer(average(recent, other)), metricName(text, other), text.integer(average(prior, other)));
  const offsetByAssist = tank.tankType === 'lightTank' && kind === 'damage' && direction === 'down'
    && value(recent, 'combined') >= value(prior, 'combined');
  const byEffect = (a: Sample, b: Sample) => (individual(a, metric) - individual(b, metric)) * (up ? -1 : 1) || b.playedAt - a.playedAt;
  return {
    ...context(tank), family, kind, target, direction, reason,
    title: offsetByAssist ? 'More assistance offset lower damage' : title,
    detail: (moved ? detail + ' ' : '') + repeated + quality + (!before && moved ? text(' The target uses your current median.') : ''),
    instruction: moved && !offsetByAssist ? tips[metric] : detail,
    score: score * (pace || map ? .75 : shot ? 1.2 : 1),
    canTrain: moved && !map && !offsetByAssist && kind !== 'opening' && !(kind === 'damage' && target <= 1),
    targetBasis: !before ? 'median' : pace ? 'first-half' : 'earlier',
    evidenceIds: ids(recent.sort(byEffect)).concat(pace ? prior.flatMap(b => 'id' in b && typeof b.id === 'number' ? [b.id] : []) : []),
  };
}

function role(b: Sample): 'assist' | 'damage' {
  return b.tankType === 'lightTank' ? 'assist' : 'damage';
}

function roleContext(text: Message, games: Sample[]) {
  const tank = games[0];
  const defense = games.reduce((sum, b) => sum + b.droppedCapture, 0);
  const spotted = games.reduce((sum, b) => sum + b.spotted, 0);
  const blocked = games.reduce((sum, b) => sum + b.damageBlocked, 0);
  return [
    tank.tankType === 'lightTank' ? text('{0} spotted', spotted) : '',
    tank.tankType === 'heavyTank' && blocked ? text('{0} damage blocked', text.integer(blocked)) : '',
    defense ? text('{0} base capture points reset', defense) : '',
  ].filter(Boolean).join(' · ');
}

function classes(text: Message, groups: Group[]): Ranked[] {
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
    const extra = roleContext(text, games);
    results.push({
      ...context(focus.games[0]), family: 'class', kind: metric, target: Math.max(1, Math.round(focus.before)), direction,
      title: text('Tier {0} · {1}', romanTier(tank.tier), text(names[tank.tankType!] ?? tank.tankType!)),
      reason: text('{0} average {1} in {2} battles vs {3} for the same tank mix.', text.integer(average(games, metric)), metricName(text, metric), games.length, text.integer(expected)),
      detail: text('{0} tanks, {1} earlier reports. ', group.length, group.reduce((n, g) => n + g.prior.length, 0)) +
        (direction === 'steady' ? text('No consistent change across tanks.') : text('Clearest shift on {0}.', focus.games[0].tankName)) +
        (extra ? ` ${extra}.` : ''),
      evidenceIds: ids(games), instruction: direction === 'steady'
        ? contribution(text, total(games, 'damage'), total(games, 'assist')) : tips[metric],
      score: direction === 'steady' ? 0 : focus.score * .8,
    });
  }
  return results;
}

function trend(text: Message, group: Group, first: number): Ranked | undefined {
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
    reason: text('Average {0} · {1} now ({2}), {3} in the prior week ({4}), ', metricName(text, metric), text.integer(current.now), group.games.length, text.integer(last.now), recent.length) +
      text('{0} earlier ({1}).', text.integer(current.before), earlier.length),
    detail: 'Up to 30 previous reports in 30 days. Both newer samples are compared with the oldest group.',
    instruction: recurring ? tips[metric] : 'The same change did not repeat in both periods.',
    score: recurring ? current.score * .9 : 0, evidenceIds: ids(group.games),
  };
}

export function contribution(text: Message, damage: number, assist: number) {
  const combined = damage + assist;
  if (!combined) return text('No damage dealt or assisted.');
  return text('Damage and assistance totalled {0}. Assistance accounted for {1}%.',
    text.integer(combined), text.decimal(100 * assist / combined));
}

function highlight(text: Message, games: Sample[]): Ranked | undefined {
  const best = games.reduce((a, b) => a.damage + a.assist > b.damage + b.assist ? a : b);
  if (best.damage + best.assist <= 0) return;
  const metric = role(best);
  return {
    ...context(best), family: 'highlight', direction: 'observation', kind: metric, target: Math.max(1, best[metric]),
    title: best.result === 'loss' ? 'Highest combined result despite a loss' : 'Highest combined result',
    reason: text('{0} · {1} damage and {2} assisted.', text.mapName(best.mapName), text.integer(best.damage), text.integer(best.assist)),
    detail: [text('Highest combined result in {0} full reports.', games.length), roleContext(text, [best])].filter(Boolean).join(' '),
    instruction: contribution(text, best.damage, best.assist),
    evidenceIds: [best.id],
  };
}

/** Inputs are complete Random reports, ordered oldest to newest, and up to 30
 * strictly earlier local reports per tank. Never pass reconstructed results. */
export function analyzeReports(games: Sample[], history: Map<string, HistoryRow[]>, ctx: Context): Finding[] {
  if (!games.length) return [];
  const text = translator(ctx.language ?? 'en');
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
    add(opening(text, group));
    const metrics: Metric[] = ['damage', 'assist'];
    if (directFire(tank)) metrics.push('accuracy', 'penetration');
    for (const measure of metrics) {
      add(compare(text, group, measure, measure === 'damage' || measure === 'assist' ? 'vehicle' : 'shooting'));
    }
    if (ctx.session && games.length >= 10) {
      const halves = { games: rows.filter(b => last.has(b)), prior: rows.filter(b => first.has(b)) };
      for (const measure of [...metrics, 'lifeTime'] as const) add(compare(text, halves, measure, 'pace'));
    }
    for (const [map, games] of groupBy(rows, b => b.mapName)) {
      if (map && games.length >= 4) add(compare(text, { games, prior }, metric, 'map'));
    }
    add(trend(text, group, ctx.first));
  }
  findings.push(...classes(text, groups.filter(g => !ctx.sparseTanks?.has(g.games[0].tankKey))));
  if (!findings.length) {
    const { games, prior } = groups.sort((a, b) =>
      Number(!!ctx.sparseTanks?.has(a.games[0].tankKey)) - Number(!!ctx.sparseTanks?.has(b.games[0].tankKey)) ||
      Number(b.prior.length >= 5) - Number(a.prior.length >= 5) ||
      b.games.length - a.games.length || b.games.at(-1)!.playedAt - a.games.at(-1)!.playedAt)[0];
    const tank = games.at(-1)!, metric = role(tank);
    const valid = games.filter(validLifetime);
    const opening = valid.length ? text(' Out before 2:00 in {0} of {1} timed.', valid.filter(earlyExit).length, valid.length) : '';
    const sparse = ctx.sparseTanks?.has(tank.tankKey);
    const history = prior.length >= 5 && !sparse;
    const size = ctx.language === 'pl' ? 'liczba bitew ' + games.length : `${games.length} ${games.length === 1 ? 'battle' : 'battles'}`;
    const reason = history
      ? text('{0} average {1} in {2} vs {3} in {4} earlier. Too few new reports for a pattern.', text.integer(average(games, metric)), metricName(text, metric), size, text.integer(average(prior, metric)), prior.length)
      : text('{0} average damage and {1} assisted in {2}.', text.integer(average(games, 'damage')), text.integer(average(games, 'assist')), size);
    const latest = earlyExit(tank)
      ? text('Destroyed after {0}s in a {1}s battle.', tank.lifeTime, tank.duration)
      : contribution(text, tank.damage, tank.assist);
    add({
      ...context(tank), family: 'vehicle', direction: 'observation',
      title: sparse ? 'Partial coverage' : history ? 'A quick comparison' : 'Build your reference',
      kind: metric, target: Math.max(1, Math.round(average(history ? prior : games, metric))),
      reason, detail: text('{0} earlier reports. A pattern needs four current and five earlier games in the same tank and mode.', prior.length) + opening,
      instruction: sparse
        ? 'Fewer than two thirds of battles in this tank have a full report. There is too little evidence to recommend a drill.'
        : [text('Latest full report for this tank and mode'), text.mapName(tank.mapName), latest].filter(Boolean).join(' · '),
      evidenceIds: ids(games.slice().reverse()),
    });
  }
  add(highlight(text, games));

  const missing = ctx.total - games.length;
  const scope = missing > 0 ? text(' {0} of {1} starts lack full reports.', missing, ctx.total) : '';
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
    if (finding.canTrain && sample) {
      // Do not filter the session's last 30 reports. Those can all belong
      // to other vehicles. Opening examples are only a subset of timed games.
      const eligibleIds = new Set(finding.evidenceIds);
      const matching = games.filter(b => b.tankKey === finding.key && b.battleType === mode &&
        (finding.family === 'opening' ? validLifetime(b) : eligibleIds.has(b.id)));
      finding.timeline = { ids: ids(matching.slice(-30)), total: matching.length };
    }
    const note = finding.family === 'highlight' ? '' : finding.family === 'pace' ? text(' {0} · same tank in both halves.', text(mode || 'Random'))
      : finding.family === 'trend' ? text(' {0} · local history.', text(mode || 'Random'))
      : text(' {0} · local history within 90 days. Balance may have changed.', text(mode || 'Random'));
    finding.detail = text(finding.detail) + note + scope;
    if (!sample?.tankType && finding.family !== 'highlight') finding.detail += text(' Unknown class. Firing checks unavailable.');
    results.push(finding);
  }
  return results;
}
