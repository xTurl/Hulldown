import type { MapPoint } from '../../shared/types/battle-map';
import type { MapView } from '../composables/useReplayCamera';
import type { MarkerId } from '../composables/useReplayTracking';

type Marker = MapPoint & { id: MarkerId; lastSeen?: number };

const radius = 10, halfWidth = 14, halfHeight = 6;
const vertical = radius + halfHeight, horizontal = radius + halfWidth;
const offsets = [[0, vertical + 1], [0, -vertical - 1], [horizontal + 1, 0], [-horizontal - 1, 0]];

// Work in the field's 500-unit viewBox so the text and spacing stay fixed on zoom.
export function lastSeenLabels(markers: Marker[], player: MapPoint | undefined, { scale, origin }: MapView) {
  const project = (p: MapPoint) => ({ x: (p.x * scale - origin.x) * 500, y: (p.y * scale - origin.y) * 500 });
  const icons = markers.map(project);
  if (player) icons.push(project(player));
  const lost = markers.flatMap(({ id, lastSeen }, i) => {
    const { x, y } = icons[i];
    return lastSeen == null || x < 0 || x > 500 || y < 0 || y > 500 ? [] : [{ id, lastSeen, x, y }];
  });
  // Hovering changes paint order. Keep label placement stable for nearby tanks.
  lost.sort((a, b) => Number(a.id) - Number(b.id));
  const labels: typeof lost = [];
  for (const tank of lost) {
    let best = tank, fewest = Infinity;
    for (const [dx, dy] of offsets) {
      const x = Math.max(halfWidth, Math.min(500 - halfWidth, tank.x + dx));
      const y = Math.max(halfHeight, Math.min(500 - halfHeight, tank.y + dy));
      const overIcon = (p: MapPoint) => Math.abs(p.x - x) < horizontal && Math.abs(p.y - y) < vertical;
      if (overIcon(tank)) continue;
      const overlaps = icons.filter(overIcon).length
        + labels.filter(l => Math.abs(l.x - x) < 2 * halfWidth && Math.abs(l.y - y) < 2 * halfHeight).length;
      if (overlaps < fewest) {
        best = { ...tank, x, y };
        fewest = overlaps;
      }
      if (!overlaps) break;
    }
    labels.push(best);
  }
  return labels;
}
