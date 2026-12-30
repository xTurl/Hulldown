import type { RecordingEvents, ShotOutcome } from '../../../shared/types/battle-map';
import type { Elevation } from './map-files';

type Surface = [material: number, position: [number, number, number]];
export type ShotEndpoint = [index: number, surface: Surface | null];

// PC 2.3/2.4 effect material indices follow first occurrence in
// system/data/material_kinds.xml. They are distinct from material IDs.
function surfaceOutcome(surface: Surface, elevation?: Elevation): ShotOutcome | undefined {
  if (!Array.isArray(surface) || surface.length !== 2) return;
  const [material, point] = surface;
  if (!Array.isArray(point) || point.length !== 3 || !point.every(Number.isFinite)) return;
  switch (material) {
    case 0: case 1: case 4: case 6: case 7: case 8: // soil, sand, snow, dirt, oil, black sand
      return 'ground';
    case 3: case 5: // wood, metal
      return 'obstacle';
    case 10:
      return 'water';
    case 2: {
      // Stone can be a terrain texture or a solid object above the ground.
      const [x, y, z] = point;
      const floor = elevation?.(x, z);
      if (floor != null && Number.isFinite(floor)) {
        if (Math.abs(y - floor) <= .08) return 'ground';
        if (y - floor > .5) return 'obstacle';
      }
      return 'stone';
    }
  }
}

export function attachOutcomes(shots: RecordingEvents['shots'], endpoints: ShotEndpoint[] | undefined,
  end: number, directHitsOnly?: number, elevation?: Elevation) {
  if (!Array.isArray(endpoints) || endpoints.length > shots.length) return;
  const seen = new Set<number>();
  for (const row of endpoints) {
    if (!Array.isArray(row) || row.length !== 2 || !Number.isSafeInteger(row[0]) || !shots[row[0]] || seen.has(row[0])) return;
    seen.add(row[0]);
  }
  // Only a complete report with all vehicle hits accounted for can
  // resolve an open tracer. A vehicle stop never appears in this list.
  const accounted = directHitsOnly != null && shots.filter(s => s.target).length === directHitsOnly;
  for (const [index, surface] of endpoints) {
    const shot = shots[index];
    if (shot.target) continue;
    if (surface === null) {
      if (accounted && shot.time + 4 <= end) shot.outcome = 'miss';
    } else {
      const outcome = surfaceOutcome(surface, elevation);
      if (outcome) shot.outcome = outcome;
    }
  }
}
