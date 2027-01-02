import type { BattleMap, MapPoint, TimedPoint, VehicleContact, VehicleHealth, VehiclePoint } from '../types/battle-map';
import { facesPlayer, sectorOf } from './firing-position';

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

// Only the minimap has explicit validity intervals. Ordinary samples still
// need a consecutive position, even on a track containing both sources.
function observedUntil(a: VehiclePoint, b: VehiclePoint | undefined, size: number, ally: boolean) {
  if (a.minimapUntil != null) return a.minimapUntil;
  return b && continuous(a, b, size, ally ? allyGap : enemyGap) ? b.time : a.time;
}

function connected(a: VehiclePoint, b: VehiclePoint, size: number, ally: boolean) {
  if (a.minimapUntil != null) {
    return b.minimapUntil != null && a.minimapUntil === b.time && continuous(a, b, size, 2.4);
  }
  return b.minimapUntil == null && continuous(a, b, size, ally ? allyGap : enemyGap);
}

export function markerAt(tank: VehicleContact, time: number, size: number, ally: boolean) {
  if (tank.destroyedAt != null && time >= tank.destroyedAt) return;
  const i = atOrBefore(tank.samples, time);
  const a = tank.samples[i], b = tank.samples[i + 1];
  if (!a || time >= observedUntil(a, b, size, ally)) return;
  return b && connected(a, b, size, ally) ? between(a, b, time) : { x: a.x, y: a.y };
}

// A visible interval includes its start and excludes its end.
// The same rule drives the marker, the coloured timeline and the jump buttons.
export function observationWindows(tank: VehicleContact, size: number, ally: boolean, start: number, end: number) {
  const windows: { start: number; end: number }[] = [];
  const { samples, destroyedAt = Infinity } = tank;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i], b = samples[i + 1];
    if (a.time > end || a.time >= destroyedAt) break;
    const until = Math.min(observedUntil(a, b, size, ally), destroyedAt);
    if (until <= start || until <= a.time) continue;
    const last = windows.at(-1);
    if (last && last.end === a.time && connected(samples[i - 1], a, size, ally)) last.end = until;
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

// Use the end of the last verified sighting, even on rewind.
// The final direct sample is at the boundary. A minimap reset has no point.
export function lastKnownAt(tank: VehicleContact, time: number, windows: ReturnType<typeof observationWindows>) {
  if (time >= Math.min(tank.destroyedAt ?? Infinity, tank.inactiveAt ?? Infinity)) return;
  const window = windows.findLast(w => w.start <= time);
  if (!window || time < window.end) return;
  const p = tank.samples[atOrBefore(tank.samples, window.end)];
  return { x: p.x, y: p.y, sector: sectorOf(p), lastSeen: window.end };
}

export function enemyTracks({ contacts, size, route }: BattleMap) {
  const start = route[0][0].time, end = route.at(-1)!.at(-1)!.time;
  return (contacts ?? []).map(tank => ({
    ...tank, windows: observationWindows(tank, size, false, start, end),
  }));
}

// Keep possible threats separate from live contacts. A grey marker can stay
// on the map long after it stops influencing the coach.
export const recentSeconds = 15;
export function lostContactsAt(tracks: ReturnType<typeof enemyTracks>, time: number) {
  return tracks.flatMap((tank, index) => {
    const last = lastKnownAt(tank, time, tank.windows);
    return last ? [{ ...last, number: index + 1 }] : [];
  });
}

export function recentContacts(lost: ReturnType<typeof lostContactsAt>, time: number) {
  return lost.filter(p => time - p.lastSeen < recentSeconds);
}

// Use the same visibility interval as the marker. Never extrapolate a hidden
// tank or use a projectile as a substitute for a contact.
export function contactsAt({ contacts, size }: BattleMap, time: number) {
  return (contacts ?? []).flatMap(({ samples, name, destroyedAt }, index) => {
    if (destroyedAt != null && time >= destroyedAt) return [];
    const i = atOrBefore(samples, time);
    const p = samples[i], next = samples[i + 1];
    if (!p || time >= observedUntil(p, next, size, false)) return [];
    return [{ ...p, name, number: index + 1, sector: sectorOf(p) }];
  });
}

// A direct-fire check belongs to one detailed sighting and one player position.
// Never carry it around a corner while the enemy marker is still visible.
export function separatedContacts(player: MapPoint, contacts: ReturnType<typeof contactsAt>, size: number) {
  const threats = contacts.filter(p => p.minimapUntil == null && p.crossfireAt &&
    Math.hypot(p.crossfireAt.x - player.x, p.crossfireAt.y - player.y) * size <= 3 && facesPlayer(p, player, size));
  const angle = (p: MapPoint) => Math.atan2(p.y - player.y, p.x - player.x);
  let largest = Math.PI / 3;
  let pair: [string, string] | undefined;
  for (const [i, a] of threats.entries()) {
    for (const b of threats.slice(i + 1)) {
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
    if (!p || time >= observedUntil(p, next, size, true)) {
      // An old distant observation cannot rule out a return to the circle.
      if (distance == null || distance <= supportRadius + 40 + 45 * (time - p.time)) uncertain = true;
      return [];
    }
    if (distance != null && distance <= supportRadius) nearby++;
    return [{ ...p, name, index, distance, letter: String.fromCharCode(65 + index), sector: sectorOf(p) }];
  });
  const nearest = player ? vehicles.reduce((a, b) => a.distance! <= b.distance! ? a : b, vehicles[0]) : undefined;
  return { vehicles, alive, nearby, nearest, uncertain };
}
