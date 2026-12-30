import { expect, it } from 'vitest';
import { applyReplayNames } from '../main/services/spatial/display-names';
import { selectedImpact } from '../renderer/utils/shot-effects';
import type { RecordingEvents } from '../shared/types/battle-map';

it('keeps identical opponents separate across totals, shots and incoming hits', () => {
  const tank = (slot: number) => ({ slot, tankId: 55, name: 'E 50 M' });
  const events: RecordingEvents = {
    duels: [2, 1].map(slot => ({ ...tank(slot), hits: 1, pens: 0, dealt: 0, taken: 0, incoming: 1 })),
    shots: [{ time: 4, target: { ...tank(1), dealt: 0, effects: ['ricochet'] }, ammo: 'APCR' }],
    zeroHits: [{ time: 4, attacker: tank(2), effects: ['deflectedBlocked'] }],
    losses: [{ time: 6, lost: 10, attacker: tank(1) }],
  };
  applyReplayNames({ status: 'events', events }, () => 'E 50 Ausf. M');
  expect(events.duels?.map(t => t.name)).toEqual(['E 50 Ausf. M #1', 'E 50 Ausf. M #2']);
  expect(selectedImpact(events, { kind: 'shot', index: 0 })).toMatchObject({
    slot: 1, title: 'Ricochet · 0 HP', ammo: 'APCR', detail: 'Shot 1 · E 50 Ausf. M #2',
  });
  expect(selectedImpact(events, { kind: 'zeroHit', index: 0 })).toMatchObject({
    slot: 2, title: 'Deflection → stopped by armor · 0 HP', detail: 'E 50 Ausf. M #1',
  });
  expect(selectedImpact(events, { kind: 'loss', index: 0 })?.detail).toBe('E 50 Ausf. M #2');
});

it('does not associate hidden opponents or infer a penetration from HP loss', () => {
  const events: RecordingEvents = {
    shots: [{ time: 1, target: { name: 'Manticore', dealt: 576 }, ammo: 'HE' }],
    losses: [{ time: 3, lost: 100 }],
  };
  expect(selectedImpact(events, { kind: 'shot', index: 0 })?.title).toBe('Damage dealt · 576 HP');
  expect(selectedImpact(events, { kind: 'loss', index: 0 })?.slot).toBeUndefined();
  expect(selectedImpact(events, { kind: 'shot', index: 1 })).toBeUndefined();
});
