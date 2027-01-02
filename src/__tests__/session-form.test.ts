import { describe, expect, it } from 'vitest';
import { sessionForm } from '../main/coach/session-form';
import type { Sample } from '../main/coach/insights';

function games() {
  return Array.from({ length: 10 }, (_, i): Sample => ({
    id: i + 1, playedAt: i, tankName: 'A', tankKey: 'a', tankType: 'mediumTank', battleType: 'Standard',
    damage: i < 5 ? 2200 : 900, assist: 50, lifeTime: i < 5 ? 340 : 90, survived: false, duration: 540,
    shots: 10, hits: 8, pens: i < 5 ? 7 : 3, mapName: 'Mines', result: 'loss', damageBlocked: 0, droppedCapture: 0, spotted: 0,
  }));
}
describe('within-session changes', () => {
  it('uses the eligible denominators and verified two-way duels', () => {
    const rows = games();
    rows[8].lifeTime = 0;
    const evidence = new Map(rows.map(b => [b.id, { duels: [
      { key: 'test:A', tankId: 1, taken: 1300, dealt: b.damage, hits: 8, pens: b.pens, incoming: 4 },
      { key: 'test:B', tankId: 2, taken: 0, dealt: 999, hits: 1, pens: 1, incoming: 0 },
    ] }]));
    expect(sessionForm(rows, new Set(), evidence)).toMatchObject([
      { kind: 'early', recent: 4, earlier: 5, previous: 0, ids: [6, 7, 8, 10] },
      { kind: 'penetration', recent: 38, previous: 88 },
      { kind: 'damage', recent: 900, previous: 2200 },
      { kind: 'trades', recent: -400, previous: 900 },
    ]);
  });
  it('rejects sparse samples, switches and a drop offset by assistance', () => {
    const rows = games();
    expect(sessionForm(rows, new Set(['a']), new Map())).toEqual([]);
    for (const key of ['tankKey', 'battleType']) {
      expect(sessionForm(rows.map((b, i) => i > 4 ? { ...b, [key]: 'other' } : b), new Set(), new Map())).toEqual([]);
    }
    const lights = rows.map(b => ({ ...b, tankType: 'lightTank', assist: 3000 - b.damage, lifeTime: 0, shots: 0 }));
    expect(sessionForm(lights, new Set(), new Map())).toEqual([]);
  });
});
