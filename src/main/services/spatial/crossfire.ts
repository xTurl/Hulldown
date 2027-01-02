import type { VehicleContact } from '../../../shared/types/battle-map';
import { facesPlayer } from '../../../shared/utils/firing-position';
import { continuous } from '../../../shared/utils/replay-positions';
import { directFire } from '../../coach/insights';
import type { Position } from './analysis';
import type { MapFiles } from './map-files';

// Test a straight line at an approximate gun height. Reject uncertain paths
// without changing the observation used by playback, flank counts or hits.
export function checkCrossfire(contacts: VehicleContact[], route: Position[], map: MapFiles) {
  const { bounds: { left, top, size }, elevation, intersectsCover } = map;
  if (contacts.length < 2 || !elevation || !intersectsCover) return;
  for (const tank of contacts) {
    if (!directFire(tank)) continue;
    let cursor = 0;
    for (const [i, enemy] of tank.samples.entries()) {
      const next = tank.samples[i + 1];
      if (enemy.minimapUntil != null || enemy.gunBearing == null || !next || next.minimapUntil != null ||
          !continuous(enemy, next, size)) continue;
      while (cursor + 1 < route.length && route[cursor + 1][0] <= enemy.time) cursor++;
      const [time, x, height, z] = route[cursor];
      if (time > enemy.time || enemy.time - time > .2) continue;
      const player = { x: (x - left) / size, y: (top - z) / size };
      if (!facesPlayer(enemy, player, size)) continue;
      const ex = left + enemy.x * size, ez = top - enemy.y * size;
      const ground = elevation(x, z), other = elevation(ex, ez);
      if (ground == null || other == null || !Number.isFinite(other) || !(Math.abs(ground - height) <= .7)) continue;
      const from = other + 2, to = height + 2;
      if (intersectsCover([ex, from, ez], [x, to, z]) !== false) continue;
      const steps = Math.ceil(Math.hypot(x - ex, z - ez));
      let step = 1;
      for (; step < steps; step++) {
        const f = step / steps;
        const h = elevation(ex + (x - ex) * f, ez + (z - ez) * f);
        if (h == null || !Number.isFinite(h) || h >= from + (to - from) * f) break;
      }
      if (step === steps) enemy.crossfireAt = player;
    }
  }
}
