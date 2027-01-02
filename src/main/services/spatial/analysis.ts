import type { BattleMap, FiringPosition, MapPoint, RecordingEvents, VehicleHealth, VehiclePoint } from '../../../shared/types/battle-map';
import { allyGap, continuous, enemyGap } from '../../../shared/utils/replay-positions';
import type { Opponents, RecordingTeam, RecordingTeams } from '../replay-evidence';
import { incomingHits, recordedTank, zeroDamageHits } from './incoming';
import { checkCrossfire } from './crossfire';
import { recordedAmmo, shotEffects, type ImpactDetails } from './shot-effects';
import { attachOutcomes, type ShotEndpoint } from './shot-outcomes';
import type { Elevation, MapFiles } from './map-files';

export type Position = [time: number, x: number, height: number, z: number];
type Tracer = [...Position, vx: number, vy: number, vz: number];
type Health = [time: number, before: number, after: number, attacker?: number, reason?: number, ammo?: string | null];
type Impact = [time: number, attacker: number, zeroPoints?: ImpactDetails[0] | null, zeroAmmo?: string | null];
export type Launch = [attacker: number, id: number, ricochet: number, tracer: Tracer, gravity: number, observed: Position | null];
type Observations = Record<number, [time: number, x: number, z: number][]>;
type Bearings = Record<number, (number | null)[]>;
type HealthTracks = Record<number, [time: number, hp: number | null][]>;
type MinimapUpdates = Record<number, [time: number, position: [number, number] | null][]>;
type ShotResult = [index: number, target: number, dealt: number, details?: ImpactDetails | null];
export type Recording = [Position[], Tracer[], number[], Health[], Impact[]?, Launch[]?, Observations?, Observations?,
  (Bearings | null)?, (HealthTracks | null)?, (MinimapUpdates | null)?, (Record<number, number> | null)?, ShotResult[]?,
  (string | null)[]?, ShotEndpoint[]?];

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
  /** Only present with a verified result and no team or splash hits. */
  directHitsOnly?: number;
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

function recordedDamage(hp: Health[], until: number) {
  if (!Array.isArray(hp) || hp.some(h => !Array.isArray(h))) return;
  let total = 0;
  for (const [i, [t, before, after]] of hp.entries()) {
    if (!Number.isSafeInteger(before) || !Number.isSafeInteger(after) || before < after || after < 0 ||
        !Number.isFinite(t) || t < 0 || t > until ||
        (i && (hp[i - 1][2] !== before || hp[i - 1][0] > t))) return;
    total += before - after;
  }
  return total;
}

function validShots(tracers: Tracer[], fired: number[], until: number) {
  return Array.isArray(tracers) && Array.isArray(fired) && (!fired.length || fired.length === tracers.length) &&
    tracers.every((row, i) => Array.isArray(row) && row.length === 7 && row.every(Number.isFinite) &&
      row[0] >= 0 && row[0] <= until && (!i || row[0] >= tracers[i - 1][0]) && Math.hypot(row[4], row[6]) >= 1 &&
      (!fired.length || (Number.isFinite(fired[i]) && Math.abs(row[0] - fired[i]) <= .25)));
}

// A result can veto a conflicting attribution, never fill in a missing hit.
function attachTargets(shots: RecordingEvents['shots'], results?: ShotResult[], enemies?: RecordingTeam, opponents?: Opponents) {
  if (!enemies || !Array.isArray(results) || results.length > shots.length) return;
  const seen = new Set<number>();
  const totals = new Map<number, { hits: number; dealt: number }>();
  for (const row of results) {
    if (!Array.isArray(row) || row.length < 3 || row.length > 4 || !row.slice(0, 3).every(Number.isSafeInteger)) return;
    const [index, id, dealt] = row;
    if (!shots[index] || seen.has(index) || dealt < 0 || dealt > 32767) return;
    seen.add(index);
    const total = totals.get(id) ?? { hits: 0, dealt: 0 };
    total.hits++;
    total.dealt += dealt;
    totals.set(id, total);
  }
  for (const [index, id, dealt, details] of results) {
    const tank = enemies.get(id);
    const total = totals.get(id)!;
    const duel = opponents?.get(id);
    if (!tank || total.dealt > (tank.maxHp ?? 32767) ||
        (opponents && (!duel || total.hits > duel.hits || total.dealt > duel.dealt))) continue;
    const effects = dealt === 0 ? shotEffects(details, tank.wheeled, duel?.pens) : undefined;
    shots[index].target = { ...recordedTank(tank), dealt, ...effects && { effects } };
  }
}

// Check the player's projectiles and HP chain independently. A one-block
// recording can supply both without using any estimated counters.
export function recordingEvents(recording: Recording, teams?: RecordingTeams, match?: Match, opponents?: Opponents,
  elevation?: Elevation): RecordingEvents {
  const [positions, tracers, fired, hp] = recording;
  const events: RecordingEvents = { shots: [], losses: [] };
  if (teams?.incomingReport) events.incomingReport = teams.incomingReport;
  const end = match?.lifeTime ?? positions?.at(-1)?.[0];
  if (end == null || !Number.isFinite(end) || end < 0 || end > 1800) return events;
  const damage = recordedDamage(hp, end + 1.5);
  if (teams?.playerMaxHp && damage != null && (!hp.length || hp[0][1] === teams.playerMaxHp) &&
      (!match || damage === match.damageReceived)) {
    const zeroHits = zeroDamageHits(recording, teams, opponents, end + 1.5);
    if (zeroHits.length) events.zeroHits = zeroHits;
    const totals = new Map<number, number>();
    for (const [, before, after, id] of hp) {
      if (id) totals.set(id, (totals.get(id) ?? 0) + before - after);
    }
    for (const [time, before, after, id, reason, ammo] of hp) {
      if (before === after) continue;
      const enemy = id && teams.enemies?.get(id);
      const attacker = id && enemy && (!opponents || opponents.get(id)?.taken === totals.get(id)) ? recordedTank(enemy) : undefined;
      events.losses.push({ time, lost: before - after, attacker, ...attacker && reason === 0 && recordedAmmo(ammo) });
    }
  }
  if (validShots(tracers, fired, end + 1) && (!match || tracers.length === match.shots)) {
    // Shell kinds align with original tracers, including shots without a confirmed target.
    const ammo = recording[13];
    const aligned = Array.isArray(ammo) && ammo.length === tracers.length;
    events.shots = tracers.map(([time], i) => ({ time, ...aligned && recordedAmmo(ammo[i]) }));
    attachTargets(events.shots, recording[12], teams?.enemies, opponents);
    attachOutcomes(events.shots, recording[14], end, match?.directHitsOnly, elevation);
  }
  return events;
}

// Without a result block, require the recording itself to agree with the
// saved report. The end of a recording isn't evidence of a destruction.
export function matchesGarage([, tracers, , hp]: Recording, match: Match, survived: boolean, maxHp?: number) {
  if (recordedDamage(hp, match.lifeTime + 1.5) !== match.damageReceived ||
      !Array.isArray(tracers) || tracers.length !== match.shots ||
      (maxHp && hp.length && hp[0][1] !== maxHp)) return false;
  const last = hp.at(-1);
  return survived ? last?.[2] !== 0 : last?.[2] === 0 && Math.abs(last[0] - match.lifeTime) <= 1.5;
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

// The minimap sends changes, including an explicit reset on loss of contact.
// Stop at the next change or direct observation. A gap in the detailed track
// must never revive an earlier minimap position.
function withMinimap(samples: VehiclePoint[], updates: MinimapUpdates[number] | undefined,
  { left, top, size }: MapFiles['bounds'], until: number, gap: number) {
  if (!Array.isArray(updates) || !updates.length || updates.length > 16384) return samples;
  const merged: VehiclePoint[] = [];
  let cursor = 0;
  for (const [i, update] of updates.entries()) {
    if (!Array.isArray(update) || update.length !== 2) return samples;
    const [time, coords] = update;
    if (!Number.isFinite(time) || time < (updates[i - 1]?.[0] ?? 0)) return samples;
    if (time >= until) break;
    while (cursor < samples.length && samples[cursor].time < time) merged.push(samples[cursor++]);
    const prev = samples[cursor - 1], next = samples[cursor];
    if (coords === null || next?.time === time || (prev && next && continuous(prev, next, size, gap))) continue;
    if (!Array.isArray(coords) || coords.length !== 2 || !coords.every(Number.isInteger)) return samples;
    const x = (coords[0] - left) / size, y = (top - coords[1]) / size;
    const minimapUntil = Math.min(until, updates[i + 1]?.[0] ?? Infinity, next?.time ?? Infinity);
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1 && minimapUntil > time) {
      merged.push({ time, x, y, minimapUntil });
    }
  }
  return merged.concat(samples.slice(cursor));
}

function teamPositions(recording: Recording, layer: 6 | 7, team: RecordingTeam | undefined, { bounds, vehicleClass }: MapFiles, end: number) {
  const data = recording[layer], bearings = recording[8], minimap = recording[10];
  if (!team || (!data && !minimap)) return;
  return Array.from(team, ([id, tank]) => {
    const track = data?.[id];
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
    const zero = tank.tankId == null ? health?.readings.find(r => r.hp === 0)?.time : undefined;
    const inactive = layer === 6 ? recording[11]?.[id] : undefined;
    const stop = Math.min(zero ?? Infinity,
      inactive != null && Number.isFinite(inactive) && inactive >= 0 ? inactive : Infinity);
    const trackEnd = Math.min(tank.until, stop, end);
    while (samples.length && samples.at(-1)!.time >= trackEnd) samples.pop();
    const positions = withMinimap(samples, minimap?.[id], bounds, trackEnd, layer === 7 ? allyGap : enemyGap);
    const contact = { ...recordedTank(tank), samples: positions, ...tankType && { tankType },
      ...layer === 6 && stop < Infinity && { inactiveAt: stop },
      ...health && { health }, ...tank.platoon && { platoon: true } };
    return tank.destroyedAt == null ? contact : { ...contact, destroyedAt: tank.destroyedAt };
  });
}

export function analyseRecording(recording: Recording, match: Match | undefined, map: MapFiles, olderMap: boolean,
  opponents?: Opponents, unseen?: number, teams?: RecordingTeams, garage?: { survived: boolean }): BattleMap | undefined {
  if (!Array.isArray(recording)) return;
  const [positions, tracers, fired, hp] = recording;
  if (!Array.isArray(positions) || positions.some(p => !Array.isArray(p) || p.length !== 4 || !p.every(Number.isFinite))) return;
  const max = teams?.playerMaxHp;
  const events = recordingEvents(recording, teams, match, opponents, olderMap ? undefined : map.elevation);
  // Use only the recording for a pending battle. Packets can continue to
  // describe the wreck after the player's HP reaches zero.
  const lastHp = events.losses.length ? hp.at(-1) : undefined;
  const until = match?.lifeTime ?? (lastHp?.[2] === 0 ? lastHp[0] : positions.at(-1)?.[0]);
  if (until == null || until < 0 || until > 1800) return;
  const { bounds: { left, top, size }, background, zoomBackground, elevation } = map;
  const point = (p: Position): MapPoint => ({ x: (p[1] - left) / size, y: (top - p[3]) / size });
  const bearings = recording[8];
  const samples: Position[] = [];
  const route: BattleMap['route'] = [];
  let previous: Position | undefined;
  let last: Position | undefined;
  let tail: VehiclePoint | undefined;
  for (const [index, p] of positions.entries()) {
    if (p[0] < 0 || p[0] > until + 1) continue;
    if (!match && previous && previous[0] >= until) break;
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
  if (samples.length < 2 || samples[0][0] > 2 || samples.at(-1)![0] < until - 2) return;
  if (tail) route.at(-1)!.push(tail);
  if (garage && (!match || !matchesGarage(recording, match, garage.survived, max))) return;
  const knownHp = match ? recordedDamage(hp, until + 1.5) === match.damageReceived : !!events.losses.length;
  const incoming = match && knownHp && (opponents || (garage && teams?.enemies))
    ? incomingHits(recording, samples, opponents, match.damageReceived, unseen, point, olderMap ? undefined : map.rocks, teams?.enemies)
    : [];
  const hasTrack = ({ samples }: { samples: VehiclePoint[] }) => samples.length >= 2 || samples[0]?.minimapUntil != null;
  const trackEnd = match ? Infinity : until;
  const contacts = teamPositions(recording, 6, teams?.enemies, map, trackEnd)?.filter(hasTrack);
  if (match && !olderMap && contacts) checkCrossfire(contacts, samples, map);
  const allies = teamPositions(recording, 7, teams?.allies, map, trackEnd);
  const base: BattleMap = { status: 'ready', size, background, zoomBackground, route, contacts, shots: [], incoming, shotsVerified: false, olderMap };
  if (garage || !match) base.partial = true;
  if (!match) base.recordingOnly = true;
  base.events = events;
  if (max && knownHp && (!hp.length || hp[0][1] === max)) {
    base.health = { max, readings: [{ time: 0, hp: max }, ...hp.map(([time, , after]) => ({ time, hp: after }))] };
  }
  if (allies?.some(hasTrack)) base.allies = allies;
  // No partial lists or invented locations. Some rapid-fire guns do not emit
  // a separate shooting notification, so require a tracer for every shot.
  if (!validShots(tracers, fired, until + 1) || (match && tracers.length !== match.shots)) return base;
  const shots: FiringPosition[] = [];
  let cursor = 0;
  for (const [i, tracer] of tracers.entries()) {
    const [time, x, , z, vx, , vz] = tracer;
    while (cursor + 1 < samples.length && samples[cursor + 1][0] <= time) cursor++;
    const p = samples[cursor];
    if (Math.abs(p[0] - time) > .35 || Math.hypot(p[1] - x, p[3] - z) > 10) return base;
    const next = tracers[i + 1]?.[0] ?? Infinity;
    const windowEnd = Math.min(next, time + 4, until + 1);
    // The last tracer at this timestamp owns the tick. Its order relative
    // to the HP change is unknown, even when both shells have known targets.
    const lostAtFire = match && knownHp && next > time
      ? hp.reduce((sum, [t, before, after]) => t === time ? sum + before - after : sum, 0) : 0;
    const losses = match && knownHp && windowEnd > time ? hp.filter(([t, before, after]) =>
      before > after && t > time && t <= windowEnd && t < next) : undefined;
    const lost = losses?.reduce((sum, [, before, after]) => sum + before - after, 0);
    const lastLoss = losses?.at(-1)?.[0];
    const movementEnd = lastLoss ?? windowEnd;
    let far = 0, end = p[0];
    for (let j = cursor + 1; j < samples.length && samples[j][0] <= movementEnd; j++) {
      const [t, px, , pz] = samples[j];
      if (t - end > .5) break;
      end = t;
      far = Math.max(far, Math.hypot(px - p[1], pz - p[3]));
    }
    const ridge = elevation && match?.directFire && !olderMap ? ridgeAt(elevation, p, tracer) : undefined;
    shots.push({ ...point(p), time, bearing: Math.atan2(vx, vz) * 180 / Math.PI, lost, ridge,
      ...lostAtFire > 0 && { lostAtFire },
      firstLossDelay: losses?.length ? losses[0][0] - time : undefined,
      lossDelay: lastLoss == null ? undefined : lastLoss - time,
      moved: end >= movementEnd - .35 && end >= time + .5 ? far : undefined });
  }
  return { ...base, shots, shotsVerified: true };
}
