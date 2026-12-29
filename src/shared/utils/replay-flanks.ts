import type { MapPoint } from '../types/battle-map';
import type { contactsAt, supportAt } from './replay-positions';

// Match the boundaries of grid columns 1–3, 4–7 and 8–0, even on maps
// where the drivable lanes do not coincide with the grid.
export const flanks = [
  { name: 'West', start: 0, end: .3 },
  { name: 'Centre', start: .3, end: .7 },
  { name: 'East', start: .7, end: 1 },
] as const;
export type Flank = typeof flanks[number];
export const flankOf = (p: MapPoint) => flanks[p.x < .3 ? 0 : p.x < .7 ? 1 : 2];

export interface ForceCount {
  ours: number;
  enemies: number;
}

export function balanceIn(flank: Flank, player: MapPoint | undefined, allies: MapPoint[], enemies: MapPoint[]): ForceCount {
  const inside = (p: MapPoint) => flankOf(p).name === flank.name;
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
export function flankChanges(frames: TacticalFrame[], losses: (number | undefined)[]) {
  const readings = frames.map(({ player, group, enemies }) => {
    const zone = flankOf(player);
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
    const friends = earlier.group.vehicles.filter(v => flankOf(v) === now.zone);
    const observed = frames.slice(established + 1, i + 5).every(f => friends.every(v =>
      (losses[v.index] ?? Infinity) <= f.time || f.group.vehicles.some(a => a.index === v.index)));
    established = -1;
    if (!observed) continue;
    const score = before.ours - before.enemies + Math.min(...run.map(r => r.enemies - r.ours));
    changes.push({ time: frames[i].time, score, flank: { zone: now.zone.name, before, now, earlier: earlier.time } });
  }
  return changes;
}
