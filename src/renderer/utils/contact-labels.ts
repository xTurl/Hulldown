import type { MapPoint } from '../../shared/types/battle-map';

// Two opposing gun pointers need 22 units each. Keep this space even
// without a bearing so toggling the layer never moves an icon.
const spacing = 44, inset = 23;

// Work in the same 500-unit viewBox as ReplayField. When several vehicles
// share a square, move their labels, leaving a dot at each actual position.
export function contactLabels<T extends MapPoint>(contacts: T[], player?: MapPoint) {
  const anchors = contacts.map(p => ({ x: p.x * 500, y: p.y * 500 }));
  const placed: MapPoint[] = [];
  if (player) placed.push({ x: player.x * 500, y: player.y * 500 });
  return contacts.map((contact, i) => {
    const point = anchors[i];
    let label = point;
    // Try half steps first to keep the label close to its real position.
    search: for (let radius = 0; radius <= 6 * spacing; radius += spacing / 2) {
      const slots = Math.max(1, Math.ceil(radius / spacing) * 8);
      for (let j = 0; j < slots; j++) {
        const angle = j * 2 * Math.PI / slots;
        const x = Math.max(inset, Math.min(500 - inset, point.x + radius * Math.cos(angle)));
        const y = Math.max(inset, Math.min(500 - inset, point.y + radius * Math.sin(angle)));
        if (placed.some(p => Math.hypot(p.x - x, p.y - y) < spacing)) continue;
        if (anchors.some((p, k) => k !== i && Math.hypot(p.x - x, p.y - y) < 18)) continue;
        label = { x, y };
        break search;
      }
    }
    placed.push(label);
    return { ...contact, point, label, offset: label.x !== point.x || label.y !== point.y };
  });
}
