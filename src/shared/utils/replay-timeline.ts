import type { BattleMap } from '../types/battle-map';
import { focusShot, sectorOf } from './firing-position';
import { continuous } from './replay-positions';
import { openingFlankAxis, type FlankChange } from './replay-flanks';
import { tacticalDecisions, type SupportChange, type Maneuver } from './replay-support';

// On maps without a terrain match we can still revisit a measured earlier
// shot. Require four full seconds of observation and no intervening shot.
export function earlierPosition({ shots, route, size }: BattleMap, index: number) {
  const shot = shots[index];
  if (!shot?.lost) return;
  const segment = route.find(part => part[0].time <= shot.time && part.at(-1)!.time >= shot.time);
  if (!segment) return;
  for (let i = index - 1; i >= 0; i--) {
    const other = shots[i];
    if (shot.time - other.time > 120 || other.time < segment[0].time) break;
    if (other.lost !== 0 || shots[i + 1].time - other.time <= 4) continue;
    const angle = Math.abs(other.bearing - shot.bearing);
    const metres = Math.round(Math.hypot(other.x - shot.x, other.y - shot.y) * size);
    if (Math.min(angle, 360 - angle) <= 30 && metres >= 15 && metres <= 80) return { index: i, metres };
  }
}

export interface ReplayEvent {
  time: number;
  kind: 'start' | 'contact' | 'shot' | 'hit' | 'support' | 'flank' | 'end';
  index: number;
  move?: { from: string; to: string; metres: number };
  support?: SupportChange;
  flank?: FlankChange;
  maneuver?: Maneuver;
}

// Flag a change of flank only as a measured shift between firing positions.
// The distance is straight-line displacement, not the length of the drive.
function largestMove({ shots, route, size }: BattleMap) {
  let best;
  let segment = 0;
  for (let i = 1; i < shots.length; i++) {
    const a = shots[i - 1], b = shots[i];
    while (segment + 1 < route.length && route[segment + 1][0].time <= a.time) segment++;
    const part = route[segment];
    if (a.time < part[0].time || b.time > part.at(-1)!.time) continue;
    const metres = Math.round(Math.hypot(b.x - a.x, b.y - a.y) * size);
    if (metres >= 150 && metres > (best?.move.metres ?? 0) && sectorOf(a) !== sectorOf(b)) {
      best = { index: i, move: { from: sectorOf(a), to: sectorOf(b), metres } };
    }
  }
  return best;
}

export function replayTimeline(map: BattleMap, axis = openingFlankAxis(map)) {
  const { route, shots, incoming, contacts, size } = map;
  const start: ReplayEvent = { kind: 'start', time: route[0][0].time, index: 0 };
  const events: ReplayEvent[] = [start];
  const highlights = [start];
  const firstContact = Math.min(...(contacts ?? []).map(({ samples }) =>
    samples.find((p, i) => p.time >= start.time && samples[i + 1] && continuous(p, samples[i + 1], size))?.time ?? Infinity));
  if (firstContact <= route.at(-1)!.at(-1)!.time) {
    const contact: ReplayEvent = { kind: 'contact', time: firstContact, index: 0 };
    events.push(contact);
    highlights.push(contact);
  }
  const fire = shots.map(({ time }, index): ReplayEvent => ({ kind: 'shot', time, index }));
  const hits = incoming.map(({ time }, index): ReplayEvent => ({ kind: 'hit', time, index }));
  events.push(...fire, ...hits);
  const costly = fire[focusShot(shots)];
  const biggest = hits.reduce((best, h) => incoming[h.index].lost > incoming[best.index].lost ? h : best, hits[0]);
  if (fire.length) highlights.push(fire[0]);
  if (costly?.index && shots[costly.index].lost) highlights.push(costly);
  const shift = largestMove(map);
  if (shift) {
    const arrival = fire[shift.index];
    arrival.move = shift.move;
    if (!highlights.includes(arrival)) highlights.push(arrival);
  }
  if (biggest) highlights.push(biggest);
  const decisions = tacticalDecisions(map, axis);
  const flank: ReplayEvent | undefined = decisions.flank && { ...decisions.flank, kind: 'flank', index: 0 };
  const support: ReplayEvent | undefined = decisions.support && { ...decisions.support, kind: 'support', index: 0 };
  if (flank) {
    events.push(flank);
    highlights.push(flank);
  }
  if (support) {
    events.push(support);
    highlights.push(support);
  }
  const end = Math.max(route.at(-1)!.at(-1)!.time, fire.at(-1)?.time ?? 0, hits.at(-1)?.time ?? 0);
  const finish: ReplayEvent = { kind: 'end', time: end, index: 0 };
  events.push(finish);
  highlights.push(finish);
  const byTime = (a: ReplayEvent, b: ReplayEvent) => a.time - b.time;
  const focus = support?.support?.hit ? support : costly && shots[costly.index].lost ? costly
    : biggest ?? support ?? flank ?? fire[0] ?? highlights.find(e => e.kind === 'contact') ?? start;
  return { events: events.sort(byTime), highlights: highlights.sort(byTime), end, focus, review: decisions.review };
}
