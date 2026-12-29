import type { BattleMap, FiringPosition, MapPoint } from '../../../shared/types/battle-map';
import type { Opponents } from '../replay-evidence';
import { incomingHits } from './incoming';
import type { Elevation, MapFiles } from './map-files';

export type Position = [time: number, x: number, height: number, z: number];
type Tracer = [...Position, vx: number, vy: number, vz: number];
type Health = [time: number, before: number, after: number, attacker?: number, reason?: number];
type Impact = [time: number, attacker: number];
export type Launch = [attacker: number, id: number, ricochet: number, tracer: Tracer, gravity: number, observed: Position | null];
export type Recording = [Position[], Tracer[], number[], Health[], Impact[]?, Launch[]?];

export interface Match {
  accountId: number;
  arenaId: string;
  region: string;
  playedAt: number;
  tankKey: string;
  shots: number;
  lifeTime: number;
  duration: number;
  damageReceived: number;
  directFire: boolean;
}

// Require a real rise above the vehicle's ground level as well as a screen
// relative to the trajectory. A depressed gun alone must not create a ridge.
export function ridgeAt(ground: Elevation, position: Position, shot: Tracer): FiringPosition['ridge'] {
  const [, x, y, z, vx, vy, vz] = shot;
  const speed = Math.hypot(vx, vz);
  const base = ground(position[1], position[3]);
  if (base == null || !Number.isFinite(base) || Math.abs(position[2] - base) > .7 || y - base < 1 || y - base > 5 ||
      speed < 150 || Math.abs(vy / speed) > .3) return;
  let run = 0;
  let peak: { distance: number; height: number } | null = null;
  let best: { distance: number; height: number } | null = null;
  for (let d = 5; d <= 35; d++) {
    const h = ground(x + vx / speed * d, z + vz / speed * d);
    if (h == null || !Number.isFinite(h)) return;
    const rise = h - base;
    const screen = rise - vy / speed * d;
    if (screen >= y - base + .2) return; // tracer and terrain disagree
    if (rise < .5 || screen < .8 || screen > y - base - .1) {
      run = 0;
      peak = null;
      continue;
    }
    if (!peak || rise > peak.height) peak = { distance: d, height: rise };
    if (++run >= 3 && (!best || peak.height > best.height)) best = peak;
  }
  return best && { distance: best.distance, height: Math.round(best.height * 10) / 10 };
}

function healthMatches(hp: Health[], match: Match) {
  if (!Array.isArray(hp) || hp.some(h => !Array.isArray(h))) return false;
  let total = 0;
  for (const [i, [t, before, after]] of hp.entries()) {
    if (!Number.isSafeInteger(before) || !Number.isSafeInteger(after) || before < after || after < 0 ||
        !Number.isFinite(t) || t < 0 || t > match.lifeTime + 1.5 ||
        (i && (hp[i - 1][2] !== before || hp[i - 1][0] > t))) return false;
    total += before - after;
  }
  return total === match.damageReceived;
}

export function analyseRecording(recording: Recording, match: Match, map: MapFiles, olderMap: boolean,
  opponents?: Opponents, unseen?: number): BattleMap | undefined {
  if (!Array.isArray(recording)) return;
  const [positions, tracers, fired, hp] = recording;
  if (!Array.isArray(positions) || positions.some(p => !Array.isArray(p) || p.length !== 4 || !p.every(Number.isFinite))) return;
  const { bounds: { left, top, size }, background, elevation } = map;
  const point = (p: Position): MapPoint => ({ x: (p[1] - left) / size, y: (top - p[3]) / size });
  const samples = positions.filter(p => p[0] >= 0 && p[0] <= match.lifeTime + 1);
  if (samples.length < 2 || samples[0][0] > 2 || samples.at(-1)![0] < match.lifeTime - 2) return;
  const route: BattleMap['route'] = [];
  let previous: Position | undefined;
  let last: Position | undefined;
  for (const p of samples) {
    if (previous && p[0] < previous[0]) return;
    const { x, y } = point(p);
    if (x < -.015 || y < -.015 || x > 1.015 || y > 1.015) return;
    if (!previous || p[0] - previous[0] > 1 ||
        Math.hypot(p[1] - previous[1], p[3] - previous[3]) > 12 + 45 * (p[0] - previous[0])) {
      route.push([]);
      last = undefined;
    }
    if (!last || Math.hypot(p[1] - last[1], p[3] - last[3]) >= 2 || p === samples.at(-1)) {
      route.at(-1)!.push({ x, y, time: p[0] });
      last = p;
    }
    previous = p;
  }
  const knownHp = healthMatches(hp, match);
  const incoming = knownHp && opponents
    ? incomingHits(recording, samples, opponents, match.damageReceived, unseen, point, olderMap ? undefined : map.rocks)
    : [];
  const base: BattleMap = { status: 'ready', size, background, route, shots: [], incoming, shotsVerified: false, olderMap };
  // No partial lists or invented locations. Some rapid-fire guns do not emit
  // a separate shooting notification, so require a tracer for every shot.
  if (!Array.isArray(tracers) || tracers.length !== match.shots ||
      !Array.isArray(fired) || (fired.length && (fired.length !== match.shots || !fired.every(Number.isFinite)))) return base;
  const shots: FiringPosition[] = [];
  let cursor = 0;
  for (const [i, tracer] of tracers.entries()) {
    if (!Array.isArray(tracer) || tracer.length !== 7) return base;
    const [time, x, , z, vx, , vz] = tracer;
    if (!tracer.every(Number.isFinite) || time < 0 || time > match.lifeTime + 1 ||
        (i && time < tracers[i - 1][0]) || Math.hypot(vx, vz) < 1 ||
        (fired.length && Math.abs(time - fired[i]) > .25)) return base;
    while (cursor + 1 < samples.length && samples[cursor + 1][0] <= time) cursor++;
    const p = samples[cursor];
    if (Math.abs(p[0] - time) > .35 || Math.hypot(p[1] - x, p[3] - z) > 10) return base;
    const next = tracers[i + 1]?.[0] ?? Infinity;
    const until = Math.min(next, time + 4, match.lifeTime + 1);
    const losses = knownHp && until > time ? hp.filter(([t, before, after]) =>
      before > after && t > time && t <= until && t < next) : undefined;
    const lost = losses?.reduce((sum, [, before, after]) => sum + before - after, 0);
    const lastLoss = losses?.at(-1)?.[0];
    const movementEnd = lastLoss ?? until;
    let far = 0, end = p[0];
    for (let j = cursor + 1; j < samples.length && samples[j][0] <= movementEnd; j++) {
      const [t, px, , pz] = samples[j];
      if (t - end > .5) break;
      end = t;
      far = Math.max(far, Math.hypot(px - p[1], pz - p[3]));
    }
    const ridge = elevation && match.directFire && !olderMap ? ridgeAt(elevation, p, tracer) : undefined;
    shots.push({ ...point(p), time, bearing: Math.atan2(vx, vz) * 180 / Math.PI, lost, ridge,
      lossDelay: lastLoss == null ? undefined : lastLoss - time,
      moved: end >= movementEnd - .35 && end >= time + .5 ? far : undefined });
  }
  return { ...base, shots, shotsVerified: true };
}
