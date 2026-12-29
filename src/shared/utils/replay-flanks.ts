import type { BattleMap, MapPoint } from '../types/battle-map';
import { allyGap, continuous, enemyGap, type contactsAt, type supportAt } from './replay-positions';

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
}

export function balanceIn(flank: Flank, player: MapPoint | undefined, allies: MapPoint[], enemies: MapPoint[]): ForceCount {
  const inside = (p: MapPoint) => flankOf(p, flank.axis).name === flank.name;
  return { ours: allies.filter(inside).length + Number(!!player && inside(player)), enemies: enemies.filter(inside).length };
}

export function balanceState({ ours, enemies }: ForceCount) {
  if (!ours && !enemies) return 'unknown';
  if (!enemies) return 'uncontested';
  if (ours === enemies) return 'even';
  return ours > enemies ? 'ahead' : 'behind';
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
}

// Only flag a reversal on the player's own flank. Demand five consecutive
// outnumbered readings and account for every friendly in the earlier count.
export function flankChanges(frames: TacticalFrame[], losses: (number | undefined)[], axis: FlankAxis) {
  const readings = frames.map(({ player, group, enemies }) => {
    const zone = flankOf(player, axis);
    return { zone, ...balanceIn(zone, player, group.vehicles, enemies) };
  });
  const changes: { time: number; flank: FlankChange; score: number }[] = [];
  const competitive = (r: ForceCount) => r.ours >= 2 && r.enemies > 0 && r.ours >= r.enemies;
  let established = -1;
  for (let i = 1; i < frames.length; i++) {
    const now = readings[i], prev = readings[i - 1];
    if (now.zone !== prev.zone || !now.enemies) {
      established = -1;
      continue;
    }
    if (competitive(now) && competitive(prev)) established = i;
    if (established < 0 || i - established > 15 || now.ours >= now.enemies) continue;
    if (i + 4 >= frames.length) break;
    const run = readings.slice(i, i + 5);
    if (!run.every(r => r.zone === now.zone && r.ours < r.enemies)) continue;
    const before = readings[established], earlier = frames[established];
    const friends = earlier.group.vehicles.filter(v => flankOf(v, axis) === now.zone);
    const observed = frames.slice(established + 1, i + 5).every(f => friends.every(v =>
      (losses[v.index] ?? Infinity) <= f.time || f.group.vehicles.some(a => a.index === v.index)));
    established = -1;
    if (!observed) continue;
    const score = before.ours - before.enemies + Math.min(...run.map(r => r.enemies - r.ours));
    changes.push({ time: frames[i].time, score, flank: { zone: now.zone.name, before, now, earlier: earlier.time } });
  }
  return changes;
}
