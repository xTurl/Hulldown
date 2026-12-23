import type {
  TankAdvice, BattleDebrief, BattleRecord, WeeklyCoachReport, WeeklyMistake,
} from '../../shared/types';
import { change, directFire, eligible } from './insights';
import { getVehicle, resolveTankId } from '../services/wg-data';
import { DAY } from '../../shared/utils/time';
import { localStart } from '../services/review-window';
import { getBattlesInWindow, getBattleByArenaId, getPreviousReports } from '../services/repos/battles-repo';

// All inputs are local. Never replace a missing result with an estimate or a
// network lookup, and keep the player's saved reports separate from this view.
type Report = BattleRecord & { result: 'win' | 'loss' | 'draw' };
const model = 'local-v1';
const number = (n: number) => Math.round(n).toLocaleString('en-US');
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${number(n)}`;
const average = (rows: Report[], key: 'damage' | 'assist') =>
  Math.round(rows.reduce((sum, b) => sum + b[key], 0) / rows.length);
const wins = (rows: Report[]) => rows.filter(b => b.result === 'win').length;
const isReport = (b: BattleRecord): b is Report =>
  b.result !== 'incomplete' && !b.statsEstimated && b.source !== 'wg' && b.source !== 'dossier';
const timed = (b: Report) => b.lifeTime > 0 && b.duration >= b.lifeTime;
const earlyExit = (b: Report) => !b.survived && timed(b) && b.lifeTime < 120;
const noDamage = (b: Report) => !b.damage && !b.assist;
const lowAccuracy = (b: Report) => b.hits * 2 < b.shots;
const lowPenetration = (b: Report) => b.pens * 2 < b.hits;
const gun = (b: Report) => directFire({ tankType: b.tankType ?? getVehicle(b.tankId ?? resolveTankId(b.tankKey, b.tankName))?.type });

// These are practice prompts. The result block doesn't tell us where the
// player went, what type of shell was fired or what caused a loss.
function observations(rows: Report[], single = false): WeeklyMistake[] {
  const issues: WeeklyMistake[] = [];
  function add(test: (b: Report) => boolean, pattern: string, evidence: string, fix: string, sample = rows) {
    const n = sample.filter(test).length;
    if (single ? !n : sample.length < 4 || sample.length * 3 < rows.length * 2 || n < 2 || n / sample.length < .25) return;
    const excluded = sample.length < rows.length ? ` ${rows.length - sample.length} excluded.` : '';
    issues.push({ pattern, evidence: single ? evidence : `${n} of ${sample.length} eligible battles. ${evidence}${excluded}`, fix });
  }
  const direct = rows.filter(gun);
  const b = rows[0];
  add(earlyExit, 'Out before two minutes',
    single ? `Destroyed after ${b.lifeTime}s in a ${b.duration}s battle.` : 'Your tank was destroyed in the first 120 seconds.',
    'After your first shot, reverse into cover and check the minimap before peeking again.', rows.filter(timed));
  add(lowPenetration, 'Few hits penetrated',
    single ? `${b.pens} of ${b.hits} direct hits penetrated.` : 'Fewer than half of at least four direct hits penetrated.',
    'On your next three direct shots, check the penetration marker. If the plate stays red, look for a flatter angle.',
    direct.filter(row => eligible(row, 'penetration')));
  add(lowAccuracy, 'Few direct hits',
    single ? `${b.hits} direct hits from ${b.shots} shots.` : 'Fewer than half of at least five shots hit directly.',
    'For your next five aimed shots, stop moving before you fire. Let the reticle settle and count your direct hits.',
    direct.filter(row => eligible(row, 'accuracy')));
  add(noDamage, 'No damage or assistance',
    single ? 'No damage dealt or assisted.' : 'You recorded neither damage nor assistance.',
    'Check the minimap after the first enemy is spotted. Find a firing lane or a safe spot where allies can shoot what you light.');
  return issues;
}

function practice(b: Report): string {
  if (b.assist > b.damage) return `Revisit your first assist on ${b.mapName}. Which ally had a firing angle on that target?`;
  if (b.kills > 0) return `Replay your first kill on ${b.mapName}. Check whether you could take the same shot from cover.`;
  if (!b.shots) return 'Before the first contact, find a firing lane that leaves a route back to cover.';
  return `Revisit your first shot on ${b.mapName}. Look for a position that lets you reload out of sight.`;
}

function best(rows: Report[]): Report {
  return rows.reduce((a, b) => b.damage > a.damage || (b.damage === a.damage && b.assist > a.assist) ? b : a);
}

export function getLocalBattleDebrief(accountId: number, arenaId: string, region?: string): BattleDebrief {
  const b = getBattleByArenaId(accountId, arenaId, region);
  if (!b) throw new Error('Battle not found');
  if (!isReport(b)) throw new Error('A complete battle result is needed for a debrief.');
  const previous = b.bonusType === 1 ? getPreviousReports(accountId, b.tankKey, b.playedAt, 30, undefined, region)
    .filter(isReport).filter(row => row.battleType === b.battleType && row.playedAt >= b.playedAt - 90 * DAY) : [];
  const wentWell: string[] = [];
  const issues = observations([b], true);
  const wentWrong = issues.map(issue => issue.evidence);
  const tips = issues.map(issue => issue.fix);
  if (previous.length >= 5) {
    const averageDamage = average(previous, 'damage');
    const delta = b.damage - averageDamage;
    if (delta) (delta > 0 ? wentWell : wentWrong).push(
      `${signed(delta)} damage vs your previous ${previous.length} games in this tank (${number(averageDamage)} average).`
    );
  }
  if (b.droppedCapture) wentWell.push(`Reset ${count(b.droppedCapture, 'capture point')}.`);
  if (b.assist) wentWell.push(`${number(b.assist)} assisted damage brought your combined total to ${number(b.damage + b.assist)}.`);
  if (gun(b) && eligible(b, 'penetration') && b.pens === b.shots) wentWell.push(`All ${b.shots} shots penetrated.`);
  if (b.kills) wentWell.push(`Destroyed ${count(b.kills, 'enemy vehicle')}.`);
  if (!tips.length) tips.push(practice(b));
  return {
    summary: `${b.tankName} on ${b.mapName} · ${b.result} · ${number(b.damage)} damage · ${number(b.assist)} assisted`,
    wentWell, wentWrong, tips: tips.slice(0, 2), generatedAt: Date.now(), model,
  };
}

export function getLocalTankTips(accountId: number, tankId: number, region?: string): TankAdvice | null {
  const rows = getPreviousReports(accountId, tankId, Date.now() + 1, 20, undefined, region).filter(isReport);
  if (!rows.length) return null;
  const issues = observations(rows);
  const strengths: string[] = [];
  const weaknesses = issues.map(issue => issue.evidence);
  const tips = issues.map(issue => issue.fix);
  const top = best(rows);
  if (top.damage || top.assist) strengths.push(
    `Best damage on ${top.mapName} with ${number(top.damage)} dealt and ${number(top.assist)} assisted.`
  );
  if (rows.length >= 10) {
    const size = Math.floor(rows.length / 2);
    const recent = average(rows.slice(0, size), 'damage');
    const before = average(rows.slice(size, 2 * size), 'damage');
    if (rows.every(b => b.battleType === rows[0].battleType && b.tankKey === rows[0].tankKey) &&
        change(rows.slice(0, size), rows.slice(size, 2 * size), 'damage').direction !== 'steady') (recent > before ? strengths : weaknesses).push(
      `${signed(recent - before)} average damage over your last ${size} games (${number(recent)}) vs the previous ${size} (${number(before)}).`
    );
  }
  if (!tips.length) tips.push(noDamage(top)
    ? 'Try to register a hit or assisted damage in each of your next three battles.'
    : practice(top));
  return {
    summary: `${rows[0].tankName} · ${count(rows.length, 'random battle')} · ${count(wins(rows), 'win')} · ${number(average(rows, 'damage'))} average damage`,
    strengths, weaknesses, tips: tips.slice(0, 2), generatedAt: Date.now(),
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

export function getLocalWeeklyReport(accountId: number, now = new Date(), region?: string): WeeklyCoachReport | null {
  // Calendar days match the session view, including clock changes.
  const start = localStart(7, now);
  const rows = getBattlesInWindow(accountId, localStart(14, now) - 1, now.getTime(), region)
    .filter(isReport).filter(b => b.bonusType === 1);
  const current = rows.filter(b => b.playedAt >= start);
  if (!current.length) return null;
  const prior = groupBy(rows.filter(b => b.playedAt < start), 'tankKey');
  const changes = [...groupBy(current, 'tankKey')].flatMap(([key, games]) => {
    const previous = prior.get(key);
    if (!previous || previous.length < 5 || games.length < 5) return [];
    if (change(games, previous, 'damage').direction === 'steady') return [];
    const recent = average(games, 'damage');
    const before = average(previous, 'damage');
    const delta = recent - before;
    const call = {
      tankName: games[0].tankName,
      delta: `${signed(delta)} dmg`,
      reason: `${games[0].battleType || 'Random'} · ${number(recent)} average damage in ${games.length} battles vs ${number(before)} in ${previous.length} the previous week.`,
    };
    return [{ delta, call }];
  }).sort((a, b) => b.delta - a.delta);
  const mapPlaybook = [...groupBy(current, 'mapName')]
    .filter(([name, games]) => name && games.length >= 3)
    .sort((a, b) => b[1].length - a[1].length).slice(0, 3)
    .map(([mapName, games]) => {
      const issue = observations(games)[0];
      const example = best(games);
      const tip = issue ? issue.evidence :
        `${count(wins(games), 'win')} in ${games.length} games. ${example.tankName} led with ${number(example.damage)} damage and ${number(example.assist)} assisted.`;
      return { mapName, winRate: Math.round(wins(games) * 100 / games.length), tip };
    });
  const issues = observations(current);
  const top = best(current);
  const highlightBattle = top.damage || top.assist ? {
    arenaId: top.arenaId, tankName: top.tankName, mapName: top.mapName,
    result: top.result, damage: top.damage, frags: top.kills,
  } : null;
  return {
    summary: `${count(current.length, 'random battle')} · ${count(wins(current), 'win')} · ${number(average(current, 'damage'))} average damage · ${number(average(current, 'assist'))} assisted`,
    focusTanks: changes.filter(x => x.delta > 0).slice(0, 3).map(x => x.call),
    restTanks: changes.filter(x => x.delta < 0).slice(-3).reverse().map(x => x.call),
    mapPlaybook, mapsToAvoid: [], commonMistakes: issues.slice(0, 3),
    oneThingToFix: issues[0]?.fix ?? (noDamage(top)
      ? 'Try to register a hit or assisted damage in each of your next three games.'
      : practice(top)),
    highlightBattle, generatedAt: now.getTime(), model, periodStartMs: start, periodEndMs: now.getTime(),
  };
}
