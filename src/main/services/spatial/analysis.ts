import type { BattleMap, FiringPosition, MapPoint, VehicleHealth, VehiclePoint } from '../../../shared/types/battle-map';
import { continuous } from '../../../shared/utils/replay-positions';
import { formatTankName } from '../../../shared/utils/vehicles';
import type { Opponents, RecordingTeam, RecordingTeams } from '../replay-evidence';
import { incomingHits } from './incoming';
import type { Elevation, MapFiles } from './map-files';

export type Position = [time: number, x: number, height: number, z: number];
type Tracer = [...Position, vx: number, vy: number, vz: number];
type Health = [time: number, before: number, after: number, attacker?: number, reason?: number];
type Impact = [time: number, attacker: number];
export type Launch = [attacker: number, id: number, ricochet: number, tracer: Tracer, gravity: number, observed: Position | null];
type Observations = Record<number, [time: number, x: number, z: number][]>;
type Bearings = Record<number, (number | null)[]>;
type HealthTracks = Record<number, [time: number, hp: number | null][]>;
export type Recording = [Position[], Tracer[], number[], Health[], Impact[]?, Launch[]?, Observations?, Observations?,
  (Bearings | null)?, (HealthTracks | null)?];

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

// Match by original sample index before dropping out-of-bounds or pre-battle
// points. An invalid optional angle must never discard a position.
function withBearing(p: VehiclePoint, angles: (number | null)[] | undefined, index: number, length: number) {
  const angle = Array.isArray(angles) && angles.length === length ? angles[index] : null;
  if (angle != null && Number.isInteger(angle) && angle >= 0 && angle < 360) p.gunBearing = angle;
  return p;
}

function teamHealth(events: HealthTracks[number] | undefined, max: number | undefined, samples: VehiclePoint[],
  size: number): VehicleHealth | undefined {
  if (!max || !samples.length || !Array.isArray(events) || !events.length || events.length > 4096) return;
  const readings: VehicleHealth['readings'] = [];
  let previous = max;
  for (const event of events) {
    if (!Array.isArray(event) || event.length !== 2) return;
    const [time, hp] = event;
    if (!Number.isFinite(time) || time < (readings.at(-1)?.time ?? 0)) return;
    if (time > samples.at(-1)!.time) break;
    if (hp !== null) {
      if (!Number.isSafeInteger(hp) || hp < 0 || hp > previous) return;
      previous = hp;
    }
    readings.push({ time, hp });
  }
  // A missed position sample doesn't reset a persistent health property.
  // A route break (>1 s or a jump) without an enter/leave packet is suspect.
  let cursor = 0;
  const gaps: VehicleHealth['readings'] = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (continuous(a, b, size, 1)) continue;
    while (cursor < readings.length && readings[cursor].time <= a.time) cursor++;
    if (readings[cursor - 1]?.hp != null && (!readings[cursor] || readings[cursor].time > b.time)) {
      gaps.push({ time: b.time, hp: null });
    }
  }
  if (readings.some(r => r.hp != null)) return { max, readings: readings.concat(gaps).sort((a, b) => a.time - b.time) };
}

function teamPositions(recording: Recording, layer: 6 | 7, team: RecordingTeam | undefined, { bounds, vehicleClass }: MapFiles) {
  const data = recording[layer], bearings = recording[8];
  if (!data || !team) return;
  return Array.from(team, ([id, tank]) => {
    const track = data[id];
    const valid = Array.isArray(track) && track.every((p, i) => Array.isArray(p) && p.length === 3 &&
      p.every(Number.isFinite) && (!i || p[0] > track[i - 1][0]));
    // Omit observations outside the arena while keeping gaps and later updates.
    const samples: VehiclePoint[] = [];
    if (valid) track.forEach(([time, x, z], i) => {
      if (time < 0 || time >= tank.until) return;
      const p = { time, x: (x - bounds.left) / bounds.size, y: (bounds.top - z) / bounds.size };
      if (p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) samples.push(withBearing(p, bearings?.[id], i, track.length));
    });
    const tankType = vehicleClass?.(tank.key);
    const health = teamHealth(recording[9]?.[id], tank.maxHp, samples, bounds.size);
    // A one-block recording can keep sending positions for a wreck. Stop
    // displaying it, without inventing a confirmed death from the roster.
    const zero = health?.readings.find(r => r.hp === 0);
    if (zero && tank.tankId == null) {
      while (samples.length && samples.at(-1)!.time >= zero.time) samples.pop();
    }
    const contact = { name: formatTankName(tank.key), tankId: tank.tankId, samples, ...tankType && { tankType },
      ...health && { health }, ...tank.platoon && { platoon: true } };
    return tank.destroyedAt == null ? contact : { ...contact, destroyedAt: tank.destroyedAt };
  });
}

export function analyseRecording(recording: Recording, match: Match, map: MapFiles, olderMap: boolean,
  opponents?: Opponents, unseen?: number, teams?: RecordingTeams, garage?: { survived: boolean }): BattleMap | undefined {
  if (!Array.isArray(recording)) return;
  const [positions, tracers, fired, hp] = recording;
  if (!Array.isArray(positions) || positions.some(p => !Array.isArray(p) || p.length !== 4 || !p.every(Number.isFinite))) return;
  const { bounds: { left, top, size }, background, zoomBackground, elevation } = map;
  const point = (p: Position): MapPoint => ({ x: (p[1] - left) / size, y: (top - p[3]) / size });
  const bearings = recording[8];
  const samples: Position[] = [];
  const route: BattleMap['route'] = [];
  let previous: Position | undefined;
  let last: Position | undefined;
  let tail: VehiclePoint | undefined;
  for (const [index, p] of positions.entries()) {
    if (p[0] < 0 || p[0] > match.lifeTime + 1) continue;
    samples.push(p);
    if (previous && p[0] < previous[0]) return;
    const { x, y } = point(p);
    if (x < -.015 || y < -.015 || x > 1.015 || y > 1.015) return;
    if (!previous || p[0] - previous[0] > 1 ||
        Math.hypot(p[1] - previous[1], p[3] - previous[3]) > 12 + 45 * (p[0] - previous[0])) {
      if (tail) route.at(-1)!.push(tail);
      route.push([]);
      last = undefined;
    }
    tail = withBearing({ x, y, time: p[0] }, bearings?.[0], index, positions.length);
    // Keep a clock even while stationary so playback never stretches a short
    // move over a long stop, or joins two segments across a recording gap.
    if (!last || p[0] - last[0] >= .5 || Math.hypot(p[1] - last[1], p[3] - last[3]) >= 2) {
      route.at(-1)!.push(tail);
      tail = undefined;
      last = p;
    }
    previous = p;
  }
  if (samples.length < 2 || samples[0][0] > 2 || samples.at(-1)![0] < match.lifeTime - 2) return;
  if (tail) route.at(-1)!.push(tail);
  const knownHp = healthMatches(hp, match);
  // Without a result block, require the recording itself to agree with the
  // saved report. The end of a recording isn't evidence of a destruction.
  const max = teams?.playerMaxHp;
  if (garage) {
    if (!knownHp || !Array.isArray(tracers) || tracers.length !== match.shots ||
        (max && hp.length && hp[0][1] !== max)) return;
    const last = hp.at(-1);
    if (garage.survived ? last?.[2] === 0 : last?.[2] !== 0 || Math.abs(last[0] - match.lifeTime) > 1.5) return;
  }
  const incoming = knownHp && opponents
    ? incomingHits(recording, samples, opponents, match.damageReceived, unseen, point, olderMap ? undefined : map.rocks)
    : [];
  const contacts = teamPositions(recording, 6, teams?.enemies, map)?.filter(t => t.samples.length >= 2);
  const allies = teamPositions(recording, 7, teams?.allies, map);
  const base: BattleMap = { status: 'ready', size, background, zoomBackground, route, contacts, shots: [], incoming, shotsVerified: false, olderMap };
  if (garage) base.partial = true;
  if (max && knownHp && (!hp.length || hp[0][1] === max)) {
    base.health = { max, readings: [{ time: 0, hp: max }, ...hp.map(([time, , after]) => ({ time, hp: after }))] };
  }
  if (allies?.some(t => t.samples.length >= 2)) base.allies = allies;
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
