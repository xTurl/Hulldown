import type { BattleMap, IncomingHit, MapPoint } from '../types/battle-map';
import { sectorOf } from './firing-position';
import { flankChanges, type FlankAxis, type FlankChange, type TacticalFrame } from './replay-flanks';
import { contactsAt, enemyTracks, lostContactsAt, playerAt, recentContacts, supportAt, supportRadius } from './replay-positions';

export interface Maneuver extends MapPoint {
  sector: string;
  letter: string;
  metres: number;
}

export interface SupportLoss {
  time: number;
  nearby: number;
  cause: 'player' | 'retreat' | 'ally' | 'split' | 'destroyed';
  tanks: string[];
}

export interface SupportReview {
  together: number;
  count: number;
  changedAt: number;
  remaining: number;
  losses: SupportLoss[];
  threat?: string;
  hit?: IncomingHit;
}

export interface SupportChange extends SupportReview {
  advanced: boolean;
  returning: boolean;
  ally: string;
  fallback?: string;
}

interface Frame extends TacticalFrame { isolated: boolean }
type Ally = Frame['group']['vehicles'][number];
export interface Decision {
  time: number;
  maneuver?: Maneuver;
  alone: boolean;
  exchange?: { dealt: number; lost: number };
}
type SupportDecision = Decision & { support: SupportChange };
type FlankDecision = Decision & { flank: FlankChange };

const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function formationAt(map: BattleMap, part: BattleMap['route'][number], time: number) {
  const player = playerAt([part], time)!;
  const group = supportAt(map, time, player)!;
  const isolated = !group.nearby && !group.uncertain && (group.vehicles.length > 0 || !group.alive);
  return { time, player, group, isolated };
}

export const decisionSeconds = 15;

// A recent sighting can rule out a direction without establishing a live threat.
export function maneuverAt({ player, group, enemies, recent, time }: TacticalFrame, { size, allies }: BattleMap): Maneuver | undefined {
  const risks = [...enemies, ...recent];
  const candidates = group.vehicles.filter(v => v.distance! >= Math.max(60, size * .08) && v.distance! <= 300 && v.sector !== sectorOf(player))
    .sort((a, b) => a.distance! - b.distance!);
  for (const ally of candidates) {
    const track = allies?.[ally.index];
    if (!track || Math.min(track.destroyedAt ?? Infinity, track.inactiveAt ?? Infinity) <= time + decisionSeconds) continue;
    const blocked = risks.some(enemy => {
      if (enemy.sector === ally.sector || distance(enemy, ally) * size <= supportRadius) return true;
      const dot = (enemy.x - player.x) * (ally.x - player.x) + (enemy.y - player.y) * (ally.y - player.y);
      return distance(enemy, player) * size <= 300 && dot > 0;
    });
    if (!blocked) return { x: ally.x, y: ally.y, sector: ally.sector, letter: ally.letter, metres: Math.round(ally.distance!) };
  }
}

// Count only verified damage from shots fired in the window. It may be
// incomplete, so only use it when it already exceeds all recorded HP losses.
function favorableExchange(map: BattleMap, time: number) {
  const end = time + decisionSeconds;
  if (!map.events || map.partial || !map.health || !map.shotsVerified ||
      !map.route.some(part => part[0].time <= time && part.at(-1)!.time >= end)) return;
  const lost = map.events.losses.reduce((sum, h) => h.time >= time && h.time <= end ? sum + h.lost : sum, 0);
  if (!lost) return;
  const dealt = map.events.shots.reduce((sum, s) => s.time >= time && s.time <= end ? sum + (s.target?.dealt ?? 0) : sum, 0);
  if (dealt > lost) return { dealt, lost };
}

function decisionAt(map: BattleMap, frame: TacticalFrame, returning = false): Decision {
  const { time, group } = frame;
  const alone = group.alive === 0;
  const exchange = favorableExchange(map, time);
  const maneuver = alone || exchange || returning ? undefined : maneuverAt(frame, map);
  return { time, alone, exchange, maneuver };
}

// Compare how much each vehicle widened the gap. Average the two orders
// in which we could move the endpoints, so either tank can be stationary.
function separationCause(map: BattleMap, from: Frame, to: Frame, ally: Ally, other: Ally): SupportLoss['cause'] {
  const increase = other.distance! - ally.distance!;
  const own = (increase + (distance(to.player, ally) - distance(from.player, other)) * map.size) / 2;
  const theirs = increase - own;
  if (own >= 25 && own >= 2 * theirs) return 'player';
  if (theirs >= 25 && theirs >= 2 * own) {
    const spawn = map.route[0][0];
    return (distance(spawn, ally) - distance(spawn, other)) * map.size >= 25 ? 'retreat' : 'ally';
  }
  return 'split';
}

// Follow the same vehicles from the comparison to their final exit. Gaps
// cannot establish movement. A matching death may end the last short gap.
function lossHistory(map: BattleMap, frames: Frame[], before: number, start: number) {
  const steps: SupportLoss[] = [];
  for (const [index, ally] of map.allies!.entries()) {
    const at = (i: number) => frames[i].group.vehicles.find(v => v.index === index);
    let first = -1, last = -1, connectedFrom = before;
    for (let i = before; i < start; i++) {
      const current = at(i);
      if (!current) connectedFrom = i + 1;
      else if (current.distance! <= supportRadius) {
        if (first < connectedFrom) first = i;
        last = i;
      }
    }
    if (first < 0) continue;
    const tank = at(first)!;
    const death = ally.destroyedAt;
    let cause: SupportLoss['cause'], time: number;
    if (death != null && death <= frames[start].time && death - frames[last].time <= 2 && !at(last + 1)) {
      cause = 'destroyed';
      time = death;
    } else {
      const next = at(last + 1);
      if (!next || next.distance! <= supportRadius) continue;
      cause = separationCause(map, frames[first], frames[last + 1], tank, next);
      time = frames[last + 1].time;
    }
    const label = tank.name + ' (' + tank.letter + ')';
    const same = steps.find(s => s.time === time && s.cause === cause);
    if (same) same.tanks.push(label);
    else steps.push({ time, cause, nearby: frames[time - frames[0].time].group.nearby, tanks: [label] });
  }
  return steps.sort((a, b) => a.time - b.time);
}

function previouslyTogether(map: BattleMap, frames: Frame[], start: number) {
  const last = frames.slice(Math.max(0, start - 2), start).findLast(f => f.group.nearby);
  if (!last) return;
  const current = frames[start];
  for (const tank of last.group.vehicles) {
    if (tank.distance! > supportRadius) continue;
    const gone = map.allies![tank.index].destroyedAt;
    if (gone != null && gone <= current.time) continue;
    if (!current.group.vehicles.some(v => v.index === tank.index)) return;
  }
  // Prefer a comparison about ten seconds before separation.
  let best: number | undefined;
  for (let i = Math.max(0, start - 15); i < start; i++) {
    if ((frames[i].group.nearest?.distance ?? Infinity) > 120) continue;
    if (best == null || Math.abs(start - i - 10) < Math.abs(start - best - 10)) best = i;
  }
  return best;
}

function supportDecisions(map: BattleMap, frames: Frame[], part: BattleMap['route'][number]) {
  const decisions: (SupportDecision & { score: number })[] = [];
  for (let i = 0; i < frames.length; i++) {
    if (!frames[i].isolated) continue;
    const start = i;
    while (frames[i + 1]?.isolated) i++;
    if (i - start < 6) continue;
    const before = previouslyTogether(map, frames, start);
    if (before == null) continue;
    const losses = lossHistory(map, frames, before, start);
    const earlier = frames[before];
    const advanced = losses.some(l => l.cause === 'player') && distance(frames[start].player, earlier.player) * map.size >= 75;
    const retreat = losses.some(l => l.cause === 'retreat');
    let decision: typeof decisions[number] | undefined;
    for (let j = start; j <= Math.min(i, start + 30); j++) {
      // Keep the 150 m count literal. Confirm a wider gap at the decision
      // or over the next six seconds, including threats seen later in the drive.
      if (!frames.slice(j, Math.min(i, j + 6) + 1).some(f => !f.group.alive || (f.group.nearest?.distance ?? 0) >= supportRadius + 30)) continue;
      const { player, time, enemies } = frames[j];
      const threat = enemies.filter(e => distance(player, e) * map.size <= 250)
        .sort((a, b) => distance(player, a) - distance(player, b))[0]?.sector;
      if (j !== start && !threat) continue;
      const hit = map.incoming.find(h => h.time >= time + 3 && h.time <= time + decisionSeconds &&
        h.time < frames[i].time + 1 && h.time <= part.at(-1)!.time && formationAt(map, part, h.time).isolated);
      const score = hit ? 3 : threat ? 2 : advanced || retreat ? 1 : 0;
      if (score) {
        const spawn = map.route[0][0];
        const prior = frames[Math.max(before, j - 10)].player;
        const returning = (distance(prior, spawn) - distance(player, spawn)) * map.size >= 25;
        const context = decisionAt(map, frames[j], returning);
        decision = { ...context, score, support: {
          together: earlier.time, count: earlier.group.nearby, changedAt: frames[start].time, remaining: 0,
          losses, ally: earlier.group.nearest!.name, advanced, returning, threat, hit, fallback: context.maneuver?.sector,
        } };
      }
      if (threat || hit) break;
    }
    if (decision) decisions.push(decision);
  }
  return decisions;
}

// A team can thin out without leaving the player alone. Keep this as a
// comparison, without triggering a retreat warning or a suggested move.
function nearbyDrop(map: BattleMap, frames: Frame[]): SupportReview | undefined {
  let best: SupportReview | undefined;
  for (let i = 10; i + 4 < frames.length; i++) {
    const now = frames[i], before = frames[i - 10];
    if (before.time < 30 || now.group.uncertain || before.group.uncertain) continue;
    const count = before.group.nearby, remaining = now.group.nearby;
    const drop = count - remaining;
    if (drop <= (best ? best.count - best.remaining : 0)) continue;
    if (frames.slice(i, i + 5).some(f => f.group.nearby > remaining || f.group.uncertain)) continue;
    const accounted = before.group.vehicles.every(v => v.distance! > supportRadius ||
      (map.allies![v.index].destroyedAt ?? Infinity) <= now.time || now.group.vehicles.some(a => a.index === v.index));
    if (!accounted) continue;
    const losses = lossHistory(map, frames, i - 10, i);
    if (!losses.some(l => l.time === now.time) || losses.flatMap(l => l.tanks).length < drop) continue;
    if (drop === 1 && !losses.some(l => l.cause === 'destroyed' || l.cause === 'retreat')) continue;
    best = { together: before.time, count, changedAt: now.time, remaining, losses };
  }
  return best;
}

export function tacticalDecisions(map: BattleMap, axis: FlankAxis, tracks = enemyTracks(map)) {
  if (!map.allies?.length) return {};
  const local: (SupportDecision & { score: number })[] = [];
  const flanks: (FlankDecision & { score: number })[] = [];
  let review: SupportReview | undefined;
  for (const part of map.route) {
    const frames: Frame[] = [];
    for (let t = Math.ceil(part[0].time); t <= part.at(-1)!.time; t++) {
      frames.push({ ...formationAt(map, part, t), enemies: contactsAt(map, t), recent: recentContacts(lostContactsAt(tracks, t), t) });
    }
    local.push(...supportDecisions(map, frames, part));
    if (!local.length) {
      const drop = nearbyDrop(map, frames);
      if (drop && (!review || drop.count - drop.remaining > review.count - review.remaining)) review = drop;
    }
    for (const change of flankChanges(frames, axis)) {
      const frame = frames[change.time - frames[0].time];
      flanks.push({ ...change, ...decisionAt(map, frame) });
    }
  }
  const support = local.sort((a, b) => b.score - a.score)[0];
  const flank = flanks.sort((a, b) => b.score - a.score).find(f => !support || Math.abs(f.time - support.time) > 3);
  return { support, flank, review: support?.support ?? review };
}
