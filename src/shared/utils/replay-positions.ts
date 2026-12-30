import type { BattleMap, MapPoint, TimedPoint, VehicleContact, VehicleHealth } from '../types/battle-map';
import { sectorOf } from './firing-position';

function atOrBefore(samples: { time: number }[], time: number) {
  let lo = 0, hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (samples[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export function healthAt(health: VehicleHealth | undefined, time: number) {
  if (!health) return;
  const { readings, max } = health;
  const current = readings[atOrBefore(readings, time)]?.hp;
  if (current != null) return { current, max };
}

// Only call inside a continuous segment. Interpolate the drawing coordinates,
// never the evidence used for support counts, distances, HP or gun direction.
function between(a: TimedPoint, b: TimedPoint, time: number): MapPoint {
  const fraction = (time - a.time) / (b.time - a.time);
  return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction };
}

export function playerAt(route: BattleMap['route'], time: number): (MapPoint & { gunBearing?: number }) | undefined {
  const part = route.findLast(segment => segment[0].time <= time);
  if (!part || part.at(-1)!.time < time) return;
  const i = atOrBefore(part, time);
  const a = part[i], b = part[i + 1];
  if (!b || time === a.time) return a;
  return { ...between(a, b, time), gunBearing: time - a.time <= .65 ? a.gunBearing : undefined };
}

export const enemyGap = .35, allyGap = .65;
export function continuous(a: TimedPoint, b: TimedPoint, size: number, maxGap = enemyGap) {
  const dt = b.time - a.time;
  return dt > 0 && dt <= maxGap && Math.hypot(a.x - b.x, a.y - b.y) * size <= 12 + 45 * dt;
}

export function markerAt(tank: VehicleContact, time: number, size: number, ally: boolean) {
  if (tank.destroyedAt != null && time >= tank.destroyedAt) return;
  const i = atOrBefore(tank.samples, time);
  const a = tank.samples[i], b = tank.samples[i + 1];
  if (a && b && continuous(a, b, size, ally ? allyGap : enemyGap)) return between(a, b, time);
}

// A visible interval includes its first observation and excludes the last.
// The same rule drives the marker, the coloured timeline and the jump buttons.
export function observationWindows(tank: VehicleContact, size: number, ally: boolean, start: number, end: number) {
  const windows: { start: number; end: number }[] = [];
  const { samples, destroyedAt = Infinity } = tank;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (a.time > end || a.time >= destroyedAt) break;
    if (b.time <= start || !continuous(a, b, size, ally ? allyGap : enemyGap)) continue;
    const last = windows.at(-1);
    const until = Math.min(b.time, destroyedAt);
    if (last && last.end === a.time) last.end = until;
    else windows.push({ start: Math.max(a.time, start), end: until });
  }
  return windows;
}

export function observationTrail(samples: TimedPoint[], time: number, windows: ReturnType<typeof observationWindows>) {
  const current = windows.find(w => w.start <= time && time < w.end);
  if (!current) return [];
  const last = atOrBefore(samples, time);
  const from = Math.max(current.start, time - 20);
  let first = last;
  while (first > 0 && samples[first - 1].time >= from) first--;
  return samples.slice(first, last + 1);
}

// Only show an actual observation bracketed by consecutive updates. Never
// extrapolate a hidden tank or use a projectile as a substitute for a contact.
export function contactsAt({ contacts, size }: BattleMap, time: number) {
  return (contacts ?? []).flatMap(({ samples, name, destroyedAt }, index) => {
    if (destroyedAt != null && time >= destroyedAt) return [];
    const i = atOrBefore(samples, time);
    const p = samples[i], next = samples[i + 1];
    if (!p || !next || !continuous(p, next, size)) return [];
    return [{ ...p, name, number: index + 1, sector: sectorOf(p) }];
  });
}

// Sectors to check, not lines of sight. Ignore close vehicles where even a
// small difference in sampling times can swing the bearing considerably.
export function separatedContacts(player: MapPoint, contacts: ReturnType<typeof contactsAt>, size: number) {
  const distant = contacts.filter(p => Math.hypot(p.x - player.x, p.y - player.y) * size >= 40);
  const angle = (p: MapPoint) => Math.atan2(p.y - player.y, p.x - player.x);
  let largest = Math.PI / 3;
  let pair: [string, string] | undefined;
  for (const [i, a] of distant.entries()) {
    for (const b of distant.slice(i + 1)) {
      const diff = Math.abs(angle(a) - angle(b));
      const delta = Math.min(diff, 2 * Math.PI - diff);
      if (delta >= largest && a.sector !== b.sector) {
        largest = delta;
        pair = [a.sector, b.sector];
      }
    }
  }
  return pair;
}

export const supportRadius = 150;

// Distances are ground distances to recorded vehicles. A gap near the player
// vetoes a loss-of-support warning, even if another ally is visible far away.
export function supportAt({ allies, size }: BattleMap, time: number, player?: MapPoint) {
  if (!allies?.length) return;
  let alive = 0, nearby = 0, uncertain = false;
  const vehicles = allies.flatMap(({ samples, name, destroyedAt }, index) => {
    if (destroyedAt != null && time >= destroyedAt) return [];
    alive++;
    const i = atOrBefore(samples, time);
    const p = samples[i], next = samples[i + 1];
    const distance = p && player ? Math.hypot(p.x - player.x, p.y - player.y) * size : undefined;
    // Allied samples are at least 400 ms apart. Never bridge a missing sample.
    if (!p || !next || !continuous(p, next, size, allyGap)) {
      if (distance == null || distance < supportRadius + 40) uncertain = true;
      return [];
    }
    if (distance != null && distance <= supportRadius) nearby++;
    return [{ ...p, name, index, distance, letter: String.fromCharCode(65 + index), sector: sectorOf(p) }];
  });
  const nearest = player ? vehicles.reduce((a, b) => a.distance! <= b.distance! ? a : b, vehicles[0]) : undefined;
  return { vehicles, alive, nearby, nearest, uncertain };
}
