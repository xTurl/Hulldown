import type { IncomingHit, MapPoint } from '../../../shared/types/battle-map';
import { formatTankName } from '../../../shared/utils/vehicles';
import type { Opponents } from '../replay-evidence';
import type { Launch, Position, Recording } from './analysis';
import type { MapFiles } from './map-files';

function validLaunch(row: Launch) {
  if (!Array.isArray(row) || row.length !== 6) return false;
  const [attacker, id, bounce, ray, gravity, observed] = row;
  return [attacker, id, bounce].every(Number.isSafeInteger) && Number.isFinite(gravity) &&
    Array.isArray(ray) && ray.length === 7 && ray.every(Number.isFinite) &&
    (observed === null || (Array.isArray(observed) && observed.length === 4 && observed.every(Number.isFinite)));
}

// A projectile can be recorded with a displaced start when the shooter isn't
// visible. Require an independent, recent vehicle sample at the launch point.
function origin(launch: Launch, at: Position, time: number, point: (p: Position) => MapPoint) {
  const [, id, bounce, ray, gravity, observed] = launch;
  const [t, x, y, z, vx, vy, vz] = ray;
  if (!id || bounce || !observed || gravity <= 0 || gravity > 1000 || t < 0 || t > time || time - t > 4 ||
      observed[0] > t || t - observed[0] > .25 || Math.hypot(x - observed[1], z - observed[3]) > 8 ||
      y - observed[2] < -.5 || y - observed[2] > 5) return;
  const from = point(observed);
  if (from.x < 0 || from.x > 1 || from.y < 0 || from.y > 1) return;
  const speed = Math.hypot(vx, vz);
  if (speed < 100 || speed > 3000) return;
  // Closest horizontal approach and the corresponding ballistic height.
  // Event times are client ticks, including hits in the same tick as launch.
  const dx = at[1] - x, dz = at[3] - z;
  const flight = (dx * vx + dz * vz) / (speed * speed);
  const height = y + vy * flight - gravity * flight * flight / 2 - at[2];
  if (flight <= 0 || Math.abs(time - t - flight) > .24 ||
      Math.hypot(dx - vx * flight, dz - vz * flight) > 5 || height < -1.5 || height > 5) return;
  return observed;
}

export function incomingHits(recording: Recording, samples: Position[], opponents: Opponents,
  received: number, unseen: number | undefined, point: (p: Position) => MapPoint, rocks?: MapFiles['rocks']) {
  const [, , , hp, impacts, raysFromReplay] = recording;
  if (!Array.isArray(impacts) || !impacts.length || hp.length > 256 ||
      impacts.some(i => !Array.isArray(i) || i.length !== 2 || !i.every(Number.isFinite))) return [];
  // An incomplete list cannot establish a unique origin, but the hit can still be placed.
  const launches = Array.isArray(raysFromReplay) && raysFromReplay.every(validLaunch) ? raysFromReplay : [];
  const totals = new Map<number, number>();
  for (const [, before, after, attacker] of hp) {
    if (before === after) continue;
    if (!attacker || !opponents.has(attacker)) return [];
    totals.set(attacker, (totals.get(attacker) ?? 0) + before - after);
  }
  for (const [id, enemy] of opponents) {
    if ((totals.get(id) ?? 0) !== enemy.taken) return [];
  }

  const hits: IncomingHit[] = [];
  const used = new Set<number>();
  const candidates: { hit: IncomingHit; at: Position; from: Position; id: number }[] = [];
  const counts = new Map<number, number>();
  let cursor = 0;
  for (const [time, before, after, attacker, reason] of hp) {
    if (reason !== 0 || !attacker || before <= after) continue;
    const enemy = opponents.get(attacker)!;
    const impact = impacts.findIndex(([t, id], i) => !used.has(i) && id === attacker && Math.abs(time - t) < .02);
    if (impact < 0) continue;
    used.add(impact);
    const count = (counts.get(attacker) ?? 0) + 1;
    if (count > enemy.incoming) return [];
    counts.set(attacker, count);
    while (cursor + 1 < samples.length && samples[cursor + 1][0] <= time) cursor++;
    const at = samples[cursor];
    if (at[0] > time || time - at[0] > .2) continue;
    const hit: IncomingHit = { ...point(at), time, lost: before - after, tankId: enemy.tankId,
      name: formatTankName(enemy.key).replace(/^CS (\d+)$/, 'CS-$1') };
    hits.push(hit);
    const rays = launches.filter(l => l[0] === attacker && origin(l, at, time, point));
    if (rays.length !== 1) continue;
    const [, id, , , , from] = rays[0];
    if (!from || launches.filter(l => l[0] === attacker && l[1] === id).length !== 1) continue;
    candidates.push({ hit, at, from, id });
  }

  // Never reuse one shell for two HP changes. The invisible-damage total is
  // a conservative veto only. It cannot identify any individual unseen shot.
  const unique = candidates.filter(c => !candidates.some(other => other !== c && other.id === c.id));
  if (unseen == null || !Number.isSafeInteger(unseen) || unseen < 0 ||
      unique.reduce((sum, c) => sum + c.hit.lost, 0) > received - unseen) return hits;
  for (const { hit, from, at } of unique) {
    hit.from = point(from);
    const rock = rocks?.(at, from);
    if (rock) {
      const mark = point(rock);
      if (mark.x >= 0 && mark.x <= 1 && mark.y >= 0 && mark.y <= 1) hit.rock = mark;
    }
  }
  return hits;
}
