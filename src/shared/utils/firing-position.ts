import type { BattleMap, FiringPosition, IncomingHit, MapPoint } from '../types/battle-map';

export const rows = 'ABCDEFGHJK', columns = '1234567890';
const cell = (v: number) => Math.min(9, Math.max(0, Math.floor(v * 10)));
export const sectorOf = (p: MapPoint) => rows[cell(p.y)] + columns[cell(p.x)];

const bearing = (to: MapPoint, from: MapPoint) => Math.atan2(to.x - from.x, from.y - to.y) * 180 / Math.PI;
const turn = (a: number, b: number) => (a - b + 540) % 360 - 180;
const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y);

// Use the draw circle for aimed fire. A blind shot can travel farther.
export function facesPlayer(enemy: MapPoint & { gunBearing?: number }, player: MapPoint, size: number) {
  const range = distance(enemy, player) * size;
  return range >= 40 && range <= 565 && enemy.gunBearing != null &&
    Math.abs(turn(enemy.gunBearing, bearing(player, enemy))) <= 10;
}

export function shotBeforeHit(shots: FiringPosition[], hit: IncomingHit) {
  const index = shots.findLastIndex(s => s.time <= hit.time);
  const shot = shots[index];
  return shot?.lost && hit.time > shot.time && hit.time - shot.time <= 4 ? index : undefined;
}

export function incomingContext({ shots, incoming, size }: BattleMap, index: number) {
  const hit = incoming[index];
  if (!hit?.from) return;
  const direction = bearing(hit.from, hit);
  const range = distance(hit, hit.from) * size;
  const rock = hit.rock && { left: turn(bearing(hit.rock, hit), direction) < 0,
    metres: Math.round(distance(hit, hit.rock) * size) };
  const previous = incoming.slice(0, index).findLast(p => p.from && hit.time - p.time <= 12 &&
    distance(hit, p) * size <= 15 && distance(p, p.from) * size >= 40 &&
    Math.abs(turn(direction, bearing(p.from, p))) >= 60);
  const shotIndex = shotBeforeHit(shots, hit);
  const shot = shotIndex == null ? undefined : shots[shotIndex];
  // Compare to the gun at firing time, never to an inferred hull heading.
  const angle = shot && range >= 40 && distance(shot, hit) * size <= 10
    ? turn(direction, shot.bearing) : undefined;
  return { direction, sector: sectorOf(hit.from), range: Math.round(range), rock, angle,
    otherSector: range >= 40 && previous?.from ? sectorOf(previous.from) : undefined };
}

// Only point out an actual return close to spawn. A winding road by itself
// says little about whether a shorter route was possible.
export function openingReturn({ shots, route, size }: BattleMap) {
  const first = shots[0], segment = route[0];
  if (!first || first.time < 60 || !segment?.length || route[1]?.[0].time <= first.time) return;
  const start = segment[0];
  const offset = Math.hypot(start.x - first.x, start.y - first.y) * size;
  if (offset > 150) return;
  let distance = 0, previous = start, farthest = 0;
  for (const point of segment) {
    if (point.time > first.time) break;
    distance += Math.hypot(point.x - previous.x, point.y - previous.y) * size;
    farthest = Math.max(farthest, Math.hypot(point.x - start.x, point.y - start.y) * size);
    previous = point;
  }
  if (distance < 400 || farthest < 250 || distance < offset * 3) return;
  return { distance: Math.round(distance / 10) * 10, offset: Math.round(offset), sector: sectorOf(first), time: Math.floor(first.time) };
}

export function focusShot(shots: FiringPosition[]) {
  // Start with the biggest loss, using a possible terrain screen as a tiebreaker.
  const rank = (s: FiringPosition) => (s.lost ?? 0) * 2 + Number(!!s.ridge);
  return shots.reduce((best, s, i) => rank(s) > rank(shots[best]) ? i : best, 0);
}

export function positionContext({ shots, size }: BattleMap, selected: number) {
  const shot = shots[selected];
  const distance = (other: FiringPosition) => Math.hypot(shot.x - other.x, shot.y - other.y) * size;
  const recent = shots.slice(0, selected + 1).filter(p => shot.time - p.time <= 60 && distance(p) <= 15);
  // Only compare two measured positions. Never infer that the same opponent
  // was present or that a position was reachable at the time of the first shot.
  let comparison: { index: number; metres: number } | undefined;
  if (shot.lost && shot.ridge === null) {
    for (const [index, other] of shots.entries()) {
      if (!other.ridge || other.lost !== 0 || other.lostAtFire || Math.abs(shot.time - other.time) > 120) continue;
      const angle = Math.abs(shot.bearing - other.bearing);
      const metres = Math.round(distance(other));
      if (Math.min(angle, 360 - angle) > 30 || metres < 5 || metres > 50) continue;
      if (!comparison || metres < comparison.metres) comparison = { index, metres };
    }
  }
  return { count: recent.length, repeatedLoss: recent.filter(s => s.lost).length >= 2, comparison };
}
