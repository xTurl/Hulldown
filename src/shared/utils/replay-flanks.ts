import type { BattleMap, MapPoint } from '../types/battle-map';
import { allyGap, continuous, enemyGap, type contactsAt, type recentContacts, type supportAt } from './replay-positions';

export type FlankAxis = 'x' | 'y';
export interface Flank {
  axis: FlankAxis;
  name: 'West' | 'North' | 'Centre' | 'East' | 'South';
  start: number;
  end: number;
}

function bands(axis: FlankAxis): Flank[] {
  return [
    { axis, name: axis === 'x' ? 'West' : 'North', start: 0, end: .3 },
    { axis, name: 'Centre', start: .3, end: .7 },
    { axis, name: axis === 'x' ? 'East' : 'South', start: .7, end: 1 },
  ];
}
export const flanks = bands('x');
const rows = bands('y');
export const flanksFor = (axis: FlankAxis) => axis === 'x' ? flanks : rows;
export const flankOf = (p: MapPoint, axis: FlankAxis = 'x') => flanksFor(axis)[p[axis] < .3 ? 0 : p[axis] < .7 ? 1 : 2];

// Use the axis across the teams' opening direction. Enemy positions usually
// start much later, so never use the first spot as a proxy for their spawn.
export function openingFlankAxis(map: BattleMap): FlankAxis {
  function starts(team: BattleMap['allies'], gap: number) {
    return (team ?? []).flatMap(({ samples: [a, b] }) =>
      a && b && a.time <= 5 && continuous(a, b, map.size, gap) ? [a] : []);
  }
  const ours = [map.route[0][0], ...starts(map.allies, allyGap)];
  const theirs = starts(map.contacts, enemyGap);
  const median = (points: MapPoint[], axis: FlankAxis) => {
    const values = points.map(p => p[axis]).sort((a, b) => a - b);
    return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
  };
  const centre = (points: MapPoint[]) => ({ x: median(points, 'x'), y: median(points, 'y') });
  const home = centre(ours);
  const distance = (p: MapPoint) => Math.hypot(p.x - home.x, p.y - home.y);
  let opposite: MapPoint | undefined;
  if (theirs.length >= 3 && ours.length >= 3) opposite = centre(theirs);
  else if (map.bases) {
    // On an asymmetric arena the map centre need not lie between the bases.
    const [near, far] = [...map.bases].sort((a, b) => distance(a) - distance(b));
    if (distance(near) <= .2 && distance(far) >= .35) opposite = far;
  }
  if (!opposite && ours.length < 3) return 'x';
  opposite ??= { x: .5, y: .5 };
  // Keep the familiar columns for near-diagonal starts and sparse recordings.
  return Math.abs(home.x - opposite.x) > Math.abs(home.y - opposite.y) + .05 ? 'y' : 'x';
}

export interface ForceCount {
  ours: number;
  enemies: number;
  recent?: number;
  incomplete?: boolean;
}

export function balanceIn(flank: Flank, player: MapPoint | undefined, allies: MapPoint[], enemies: MapPoint[],
  alive = allies.length, recent: MapPoint[] = []): ForceCount {
  const inside = (p: MapPoint) => flankOf(p, flank.axis).name === flank.name;
  const lost = recent.filter(inside).length;
  return { ours: allies.filter(inside).length + Number(!!player && inside(player)), enemies: enemies.filter(inside).length,
    ...lost > 0 && { recent: lost }, ...alive > allies.length && { incomplete: true } };
}

export function balanceState({ ours, enemies, incomplete, recent = 0 }: ForceCount) {
  if (incomplete) return 'incomplete';
  if (recent && !enemies) return 'lost';
  if (recent && ours >= enemies && ours <= enemies + recent) return 'uncertain';
  if (!ours && !enemies) return 'unknown';
  if (!enemies) return 'uncontested';
  if (ours === enemies) return 'even';
  return ours > enemies ? 'ahead' : 'behind';
}

// Warn about the nearest recent sighting. Distant sightings matter when
// the player's flank has gone quiet, even if other flanks still have spots.
export function recentRisk({ player, enemies, recent }: Pick<TacticalFrame, 'player' | 'enemies' | 'recent'>, axis: FlankAxis, size: number) {
  const here = flankOf(player, axis);
  const quiet = !enemies.some(e => flankOf(e, axis) === here);
  const metres = (p: MapPoint) => Math.hypot(player.x - p.x, player.y - p.y) * size;
  return recent.filter(p => metres(p) <= 250 || (quiet && flankOf(p, axis) === here))
    .sort((a, b) => metres(a) - metres(b) || b.lastSeen - a.lastSeen)[0];
}

export interface FlankChange {
  zone: Flank['name'];
  before: ForceCount;
  now: ForceCount;
  earlier: number;
}

export interface TacticalFrame {
  time: number;
  player: MapPoint;
  group: NonNullable<ReturnType<typeof supportAt>>;
  enemies: ReturnType<typeof contactsAt>;
  recent: ReturnType<typeof recentContacts>;
}

// Only flag a reversal on the player's own flank. Demand five consecutive
// outnumbered readings. An unlocated ally could be on this flank even if
// they were never part of the earlier count.
export function flankChanges(frames: TacticalFrame[], axis: FlankAxis) {
  const readings = frames.map(({ player, group, enemies, recent }) => {
    const zone = flankOf(player, axis);
    return { zone, ...balanceIn(zone, player, group.vehicles, enemies, group.alive, recent) };
  });
  const changes: { time: number; flank: FlankChange; score: number }[] = [];
  // A lost contact can make an apparent advantage uncertain. Only visible
  // enemies can establish that we are outnumbered.
  const competitive = (r: ForceCount) => r.ours >= 2 && r.enemies > 0 && r.ours >= r.enemies + (r.recent ?? 0);
  let established = -1;
  for (let i = 1; i < frames.length; i++) {
    const now = readings[i], prev = readings[i - 1];
    if (now.zone !== prev.zone || !now.enemies || now.incomplete || prev.incomplete) {
      established = -1;
      continue;
    }
    if (competitive(now) && competitive(prev)) established = i;
    if (established < 0 || i - established > 15 || now.ours >= now.enemies) continue;
    if (i + 4 >= frames.length) break;
    const run = readings.slice(i, i + 5);
    if (!run.every(r => !r.incomplete && r.zone === now.zone && r.ours < r.enemies)) continue;
    const before = readings[established], earlier = frames[established];
    established = -1;
    const score = before.ours - before.enemies - (before.recent ?? 0) + Math.min(...run.map(r => r.enemies - r.ours));
    changes.push({ time: frames[i].time, score, flank: { zone: now.zone.name, before, now, earlier: earlier.time } });
  }
  return changes;
}
