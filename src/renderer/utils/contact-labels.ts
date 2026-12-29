import type { MapPoint } from '../../shared/types/battle-map';

// Work in the same 500-unit viewBox as ReplayField. When several vehicles
// share a square, move their labels, leaving a dot at each actual position.
export function contactLabels<T extends MapPoint>(contacts: T[], player?: MapPoint) {
  const anchors = contacts.map(p => ({ x: p.x * 500, y: p.y * 500 }));
  const placed: MapPoint[] = [];
  if (player) placed.push({ x: player.x * 500, y: player.y * 500 });
  return contacts.map((contact, i) => {
    const point = anchors[i];
    let label = point;
    search: for (let radius = 0; radius <= 180; radius += 30) {
      const slots = Math.max(1, radius / 30 * 8);
      for (let j = 0; j < slots; j++) {
        const angle = j * 2 * Math.PI / slots;
        const x = point.x + radius * Math.cos(angle), y = point.y + radius * Math.sin(angle);
        if (x < 16 || x > 484 || y < 16 || y > 484) continue;
        if (placed.some(p => Math.hypot(p.x - x, p.y - y) < 30)) continue;
        if (anchors.some((p, k) => k !== i && Math.hypot(p.x - x, p.y - y) < 18)) continue;
        label = { x, y };
        break search;
      }
    }
    placed.push(label);
    return { ...contact, point, label, offset: label.x !== point.x || label.y !== point.y };
  });
}
