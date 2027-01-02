import { translator, type Language, type Message } from '../../shared/i18n';
import { earlyExit, hasBattleCoach, isReport, validLifetime, type Report } from '../../shared/utils/training';
import type {
  TankAdvice, BattleDebrief, ShootingRate, WeeklyCoachReport, WeeklyMistake,
} from '../../shared/types';
import { change, contribution, directFire, eligible, shootingThreshold, shootingTips } from './insights';
import { getVehicle, resolveTankId } from '../services/wg-data';
import { DAY } from '../../shared/utils/time';
import { localStart } from '../services/review-window';
import { getBattlesInWindow, getBattleByArenaId, getPreviousReports, getReplayEvidence } from '../services/repos/battles-repo';
import { battleContext, battleLesson, tankLesson } from './replay-coach';

// All inputs are local. Never replace a missing result with an estimate or a
// network lookup, and keep the player's saved reports separate from this view.
const model = 'local-v1';
const count = (language: Language, n: number, noun: string) => language === 'pl' ? n : `${n} ${noun}${n === 1 ? '' : 's'}`;
const average = (rows: Report[], key: 'damage' | 'assist') =>
  Math.round(rows.reduce((sum, b) => sum + b[key], 0) / rows.length);
const wins = (rows: Report[]) => rows.filter(b => b.result === 'win').length;
const noDamage = (b: Report) => !b.damage && !b.assist;
const lowAccuracy = (b: Report) => b.hits * 2 < b.shots;
const lowPenetration = (b: Report) => b.pens * 2 < b.hits;
const vehicleType = (b: Report) => b.tankType ?? getVehicle(b.tankId ?? resolveTankId(b.tankKey, b.tankName))?.type;
const gun = (b: Report) => directFire({ tankType: vehicleType(b) });
const scout = (b: Report) => vehicleType(b) === 'lightTank';

// The result block doesn't tell us where the player went, what type of
// shell was fired or what caused a loss. Keep advice separate from facts.
function observations(text: Message, rows: Report[], single = false): WeeklyMistake[] {
  const issues: WeeklyMistake[] = [];
  function add(test: (b: Report) => boolean, pattern: string, evidence: string, fix: string, sample = rows) {
    const n = sample.filter(test).length;
    if (single ? !n : sample.length < 4 || sample.length * 3 < rows.length * 2 || n < 2 || n / sample.length < .25) return;
    const excluded = sample.length < rows.length ? text(' {0} excluded.', rows.length - sample.length) : '';
    issues.push({ pattern, evidence: single ? text(evidence) : text('{0} of {1} eligible battles. {2}{3}', n, sample.length, text(evidence), excluded), fix: text(fix) });
  }
  const direct = rows.filter(gun);
  const b = rows[0];
  add(earlyExit, 'Out before two minutes',
    single ? text('Destroyed after {0}s in a {1}s battle.', b.lifeTime, b.duration) : 'Your tank was destroyed in the first 120 seconds.',
    'After your first shot, reverse into cover and check the minimap before peeking again.', rows.filter(validLifetime));
  add(lowPenetration, 'Few hits penetrated',
    single ? text('{0} of {1} direct hits penetrated.', b.pens, b.hits) : 'Fewer than half of at least four direct hits penetrated.',
    shootingTips.penetration,
    direct.filter(row => eligible(row, 'penetration')));
  add(lowAccuracy, 'Few direct hits',
    single ? text('{0} direct hits from {1} shots.', b.hits, b.shots) : 'Fewer than half of at least five shots hit directly.',
    shootingTips.accuracy,
    direct.filter(row => eligible(row, 'accuracy')));
  add(noDamage, 'No damage or assistance',
    single ? 'No damage dealt or assisted.' : 'You recorded neither damage nor assistance.',
    'Check the minimap after the first enemy is spotted. Find a firing lane or a safe spot where allies can shoot what you light.');
  return issues;
}

// Pool actual counts, never per-battle percentages. The two rates can have
// different samples (five shots for accuracy, four hits for penetration).
function shootingRates(rows: Report[], previous: Report[] = []): ShootingRate[] {
  const rates: ShootingRate[] = [];
  const direct = rows.filter(gun);
  const prior = previous.filter(gun);
  for (const kind of ['accuracy', 'penetration'] as const) {
    const sample = direct.filter(b => eligible(b, kind));
    if (sample.length * 3 < rows.length * 2) continue;
    const sum = (games: Report[]) => ({
      count: games.reduce((n, b) => n + (kind === 'accuracy' ? b.hits : b.pens), 0),
      total: games.reduce((n, b) => n + (kind === 'accuracy' ? b.shots : b.hits), 0),
    });
    const rate: ShootingRate = { kind, ...sum(sample), battles: sample.length, excluded: rows.length - sample.length };
    const earlier = prior.filter(b => eligible(b, kind));
    if (earlier.length >= 5 && earlier.length * 3 >= previous.length * 2) {
      const { count, total } = sum(earlier);
      rate.previous = { percent: 100 * count / total, battles: earlier.length };
    }
    rates.push(rate);
  }
  return rates;
}

// A difference in one battle is descriptive. Only repeated observations
// above can establish a recurring issue for the tank or week.
function firingChange(text: Message, rates: ShootingRate[]): string | undefined {
  const changes = rates.flatMap(r => r.previous
    ? [{ kind: r.kind, delta: 100 * r.count / r.total - r.previous.percent }] : []);
  // Prefer a drop the player can work on. Otherwise recognise the largest gain.
  const significant = changes.filter(r => Math.abs(r.delta) + 1e-9 >= shootingThreshold)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const shift = significant.find(r => r.delta < 0) ?? significant[0];
  if (!shift) return;
  const accuracy = shift.kind === 'accuracy';
  if (shift.delta > 0) {
    return text(accuracy ? 'Accuracy was {0} percentage points above your earlier rate.'
      : 'Penetration was {0} percentage points above your earlier rate.', text.decimal(shift.delta));
  }
  const reason = accuracy ? 'Accuracy was {0} percentage points below your earlier rate.'
    : 'Penetration was {0} percentage points below your earlier rate.';
  return text(reason, text.decimal(-shift.delta)) + ' ' + text(shootingTips[shift.kind]);
}

function resultNote(text: Message, rows: Report[], rates: ShootingRate[] = []): string {
  const damage = rows.reduce((n, b) => n + b.damage, 0);
  const assist = rows.reduce((n, b) => n + b.assist, 0);
  if (!damage && !assist) return text('No damage dealt or assisted.') + ' ' + text('Try to register a hit or assisted damage in each of your next three battles.');
  const hits = rates.find(r => r.kind === 'accuracy');
  const pens = rates.find(r => r.kind === 'penetration');
  // Use only pairs covering the same battles. Equal sample sizes alone
  // cannot establish this when some reports were skipped.
  if (damage >= assist && hits && pens && rows.every(b => !gun(b) || eligible(b, 'accuracy') === eligible(b, 'penetration'))) {
    if (pens.count === hits.total) return text('All {0} shots penetrated.', text.integer(hits.total));
    return text('Shots without a direct hit · {0}. Hits without penetration · {1}.',
      text.integer(hits.total - hits.count), text.integer(pens.total - pens.count));
  }
  if (rows.length === 1) return contribution(text, damage, assist);
  return text('You dealt or assisted damage in {0} of {1} battles, averaging {2} combined per battle.',
    rows.length - rows.filter(noDamage).length, rows.length, text.integer((damage + assist) / rows.length));
}

function best(rows: Report[]): Report {
  return rows.reduce((a, b) => b.damage > a.damage || (b.damage === a.damage && b.assist > a.assist) ? b : a);
}

export function getLocalBattleDebrief(accountId: number, arenaId: string, region?: string, language: Language = 'en'): BattleDebrief {
  const text = translator(language);
  const b = getBattleByArenaId(accountId, arenaId, region);
  if (!b) throw new Error('Battle not found');
  if (!hasBattleCoach(b)) throw new Error('A complete battle result is needed for a debrief.');
  const previous = getPreviousReports(accountId, b.tankKey, b.playedAt, 30, b.battleType, region)
    .filter(hasBattleCoach).filter(row => row.battleType === b.battleType && row.playedAt >= b.playedAt - 90 * DAY);
  const wentWell: string[] = [];
  const issues = observations(text, [b], true);
  const wentWrong = issues.map(issue => issue.evidence);
  const tips = issues.map(issue => issue.fix);
  let comparison: string | undefined;
  if (previous.length >= 5) {
    const light = scout(b);
    const mean = Math.round(previous.reduce((sum, row) => sum + row.damage + (light ? row.assist : 0), 0) / previous.length);
    const delta = b.damage + (light ? b.assist : 0) - mean;
    comparison = text(light
      ? '{0} combined damage and assistance vs your previous {1} games in this tank ({2} average).'
      : '{0} damage vs your previous {1} games in this tank ({2} average).',
    text.signed(delta), previous.length, text.integer(mean));
    if (delta) (delta > 0 ? wentWell : wentWrong).push(comparison);
  }
  if (b.droppedCapture) wentWell.push(text('Reset {0}.', count(language, b.droppedCapture, 'capture point')));
  const shooting = shootingRates([b], previous);
  const data = getReplayEvidence(accountId, [b], region).get(b.id);
  const context = data && battleContext(data);
  const replayLesson = data && context && battleLesson(text, b, data, context, gun(b), tips[0]);
  // A garage result can establish e.g. an early loss or low penetration
  // without identifying where the player stood or why a shot failed.
  const lesson = replayLesson ?? (issues[0] ? { focus: issues[0].evidence, next: issues[0].fix } : undefined);
  if (!lesson && !tips.length) tips.push(firingChange(text, shooting) ?? resultNote(text, [b], shooting));
  const combined = contribution(text, b.damage, b.assist);
  if (b.assist && !tips.includes(combined)) wentWell.push(combined);
  return {
    summary: text('{0} on {1} · {2} · {3} damage · {4} assisted', b.tankName, text.mapName(b.mapName), text(b.result), text.integer(b.damage), text.integer(b.assist)),
    rowId: b.id, context, lesson, comparison, shooting, wentWell, wentWrong,
    tips: replayLesson ? [replayLesson.next] : tips.slice(0, 2), generatedAt: Date.now(), model,
  };
}

export function getLocalTankTips(accountId: number, tankId: number, region?: string, language: Language = 'en'): TankAdvice | null {
  const text = translator(language);
  const rows = getPreviousReports(accountId, tankId, Date.now() + 1, 20, undefined, region).filter(isReport);
  if (!rows.length) return null;
  const issues = observations(text, rows);
  const strengths: string[] = [];
  const weaknesses = issues.map(issue => issue.evidence);
  const tips = issues.map(issue => issue.fix);
  const light = scout(rows[0]);
  const top = light && rows.some(b => b.assist) ? rows.reduce((a, b) => b.assist > a.assist ? b : a) : best(rows);
  if (top.damage && !(light && top.assist)) strengths.push(
    text('Best damage on {0} with {1} dealt and {2} assisted.', text.mapName(top.mapName), text.integer(top.damage), text.integer(top.assist))
  );
  else if (top.assist) strengths.push(text('Highest assistance · {0} on {1}.', text.integer(top.assist), text.mapName(top.mapName)));
  // The best battle can be anywhere in this selection. Exclude it from
  // its comparison and keep the vehicle variant and game mode fixed.
  const others = rows.filter(b => b !== top && b.tankKey === top.tankKey && b.battleType === top.battleType);
  if (others.length >= 5 && top.damage > average(others, 'damage') && gun(top) &&
      eligible(top, 'accuracy') && eligible(top, 'penetration')) {
    const sample = others.filter(b => gun(b) && eligible(b, 'accuracy') && eligible(b, 'penetration'));
    if (sample.length >= 5 && sample.length * 3 >= others.length * 2) {
      const mean = (key: 'shots' | 'pens') => text.decimal(sample.reduce((n, b) => n + b[key], 0) / sample.length);
      strengths.push(text('That battle had {0} shots and {1} penetrations. The other {2} comparable battles averaged {3} shots and {4} penetrations.',
        top.shots, top.pens, sample.length, mean('shots'), mean('pens')));
    }
  }
  if (rows.length >= 10) {
    const size = Math.floor(rows.length / 2);
    const trend = change(rows.slice(0, size), rows.slice(size, 2 * size), light ? 'combined' : 'damage');
    if (rows.every(b => b.battleType === rows[0].battleType && b.tankKey === rows[0].tankKey) && trend.direction !== 'steady') {
      const recent = Math.round(trend.now), before = Math.round(trend.before);
      (recent > before ? strengths : weaknesses).push(text(light
        ? '{0} average damage and assistance combined over your last {1} games ({2}) vs the previous {3} ({4}).'
        : '{0} average damage over your last {1} games ({2}) vs the previous {3} ({4}).',
      text.signed(recent - before), size, text.integer(recent), size, text.integer(before)));
    }
  }
  const shooting = shootingRates(rows);
  const lesson = tankLesson(text, rows, getReplayEvidence(accountId, rows, region));
  if (!lesson && !tips.length) tips.push(resultNote(text, rows, shooting));
  return {
    summary: text('{0} · {1} · {2} · {3} average damage', rows[0].tankName, count(language, rows.length, 'random battle'), count(language, wins(rows), 'win'), text.integer(average(rows, 'damage'))),
    lesson, shooting, strengths, weaknesses, tips: lesson ? [lesson.next] : tips.slice(0, 2), generatedAt: Date.now(),
  };
}

function groupBy(rows: Report[], key: 'tankKey' | 'mapName') {
  const groups = new Map<string, Report[]>();
  for (const b of rows) {
    const id = key === 'tankKey' ? JSON.stringify([b.tankKey, b.battleType]) : b.mapName;
    const group = groups.get(id) ?? [];
    group.push(b);
    groups.set(id, group);
  }
  return groups;
}

export function getLocalWeeklyReport(accountId: number, now = new Date(), region?: string, language: Language = 'en'): WeeklyCoachReport | null {
  const text = translator(language);
  // Calendar days match the session view, including clock changes.
  const start = localStart(7, now);
  const rows = getBattlesInWindow(accountId, localStart(14, now) - 1, now.getTime(), region)
    .filter(hasBattleCoach);
  const current = rows.filter(b => b.playedAt >= start);
  if (!current.length) return null;
  const prior = groupBy(rows.filter(b => b.playedAt < start), 'tankKey');
  const changes = [...groupBy(current, 'tankKey')].flatMap(([key, games]) => {
    const previous = prior.get(key);
    if (!previous || previous.length < 5 || games.length < 5) return [];
    const light = scout(games[0]);
    const trend = change(games, previous, light ? 'combined' : 'damage');
    if (trend.direction === 'steady') return [];
    const recent = Math.round(trend.now);
    const before = Math.round(trend.before);
    const delta = recent - before;
    const call = {
      tankKey: games[0].tankKey, tankName: games[0].tankName,
      delta: text(light ? '{0} combined' : '{0} dmg', text.signed(delta)),
      reason: text(light
        ? '{0} · {1} average damage and assistance combined in {2} battles vs {3} in {4} the previous week.'
        : '{0} · {1} average damage in {2} battles vs {3} in {4} the previous week.',
      text(games[0].battleType || 'Random'), text.integer(recent), games.length, text.integer(before), previous.length),
    };
    return [{ delta, call }];
  }).sort((a, b) => b.delta - a.delta);
  const mapPlaybook = [...groupBy(current, 'mapName')]
    .filter(([name, games]) => name && games.length >= 3)
    .sort((a, b) => b[1].length - a[1].length).slice(0, 3)
    .map(([mapName, games]) => {
      const issue = observations(text, games)[0];
      const example = best(games);
      const tip = issue ? issue.evidence :
        text('{0} in {1} games. {2} led with {3} damage and {4} assisted.', count(language, wins(games), 'win'), games.length, example.tankName, text.integer(example.damage), text.integer(example.assist));
      return { mapName, winRate: Math.round(wins(games) * 100 / games.length), tip };
    });
  const issues = observations(text, current);
  const top = best(current);
  const highlightBattle = top.damage || top.assist ? {
    arenaId: top.arenaId, tankKey: top.tankKey, tankName: top.tankName, mapName: top.mapName,
    result: top.result, damage: top.damage, frags: top.kills,
  } : null;
  return {
    summary: text('{0} · {1} · {2} average damage · {3} assisted', count(language, current.length, 'random battle'), count(language, wins(current), 'win'), text.integer(average(current, 'damage')), text.integer(average(current, 'assist'))),
    focusTanks: changes.filter(x => x.delta > 0).slice(0, 3).map(x => x.call),
    restTanks: changes.filter(x => x.delta < 0).slice(-3).reverse().map(x => x.call),
    mapPlaybook, mapsToAvoid: [], commonMistakes: issues.slice(0, 3),
    oneThingToFix: issues.length ? issues[0].evidence + ' ' + issues[0].fix : resultNote(text, current),
    highlightBattle, generatedAt: now.getTime(), model, periodStartMs: start, periodEndMs: now.getTime(),
  };
}
