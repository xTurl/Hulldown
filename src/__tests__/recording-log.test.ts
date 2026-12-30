import { afterEach, describe, expect, it } from 'vitest';
import type { RecordingEvents } from '../shared/types/battle-map';
import { language } from '../renderer/i18n';
import { recordingColumns } from '../renderer/utils/recording-log';

afterEach(() => { language.value = 'en'; });

describe('recording log filters', () => {
  const attacker = { name: 'Tesák', slot: 2 };
  const target = { name: 'UDES 15/16', slot: 1, dealt: 0 };
  const events: RecordingEvents = {
    shots: [
      { time: 1, outcome: 'miss' },
      { time: 2, target: { ...target, effects: ['unconfirmed'] } },
      { time: 3, ammo: 'APCR', target: { ...target, effects: ['ricochet', 'trackHit'] } },
      { time: 4, target: { ...target, effects: ['deflectedBlocked'] } },
      { time: 5, target: { ...target, effects: ['deflected'] } },
      { time: 6 },
      { time: 7, ammo: 'HE', target: { ...target, dealt: 576 } },
      { time: 8, outcome: 'ground' },
    ],
    losses: [{ time: 2, lost: 32, attacker }, { time: 5, lost: 150 }],
    zeroHits: [
      { time: 1, attacker, effects: ['blocked'] },
      { time: 2, attacker, ammo: 'AP', effects: ['ricochet'] },
      { time: 3, attacker, effects: ['deflected', 'gunHit'] },
    ],
    incomingReport: { zeroHits: 6, ricochets: 0 },
  };
  it('distinguishes an unknown outcome from a miss, an impact and an unconfirmed penetration', () => {
    const [shots] = recordingColumns(events);
    const indices = (key: string) => shots.options.find(o => o.key === key)?.rows.map(r => r.index);
    expect(indices('unknown')).toEqual([5]);
    expect(indices('unconfirmed')).toEqual([1]);
    expect(indices('ricochet')).toEqual([2]);
    expect(indices('deflected')).toEqual([3, 4]);
    expect(indices('blocked')).toEqual([3]);
    expect(indices('zero')).toEqual([1, 2, 3, 4]);
    expect(indices('damage')).toEqual([6]);
    expect(shots.options[0].rows[2]).toMatchObject({
      kind: 'shot', slot: 1, ammo: 'APCR', effect: 'Ricochet · Track hit', label: expect.stringContaining('shot 3'),
    });
  });
  it('shows Polish labels and counts for zero HP outcomes even if the replay has no map', () => {
    language.value = 'pl';
    const [shots, incoming] = recordingColumns(events);
    expect(shots.label).toBe('Moje strzały');
    expect(incoming.label).toBe('Trafienia i straty HP');
    expect(incoming.options.find(o => o.key === 'damage')?.label).toBe('Utrata HP');
    expect(shots.options.find(o => o.key === 'damage')?.label).toBe('Zadane obrażenia');
    expect(shots.options.find(o => o.key === 'blocked')?.rows[0].effect).toBe('Odbicie → zatrzymanie na pancerzu');
    expect(shots.options.find(o => o.key === 'unconfirmed')?.rows[0].effect).toBe('Przebicie niepotwierdzone');
    expect(shots.options.find(o => o.key === 'unknown')?.rows[0].tank).toBe('Wynik nieznany');
  });
  it('preserves independent event indices, duplicate timings, slots, and unknown attackers', () => {
    const [, hits] = recordingColumns(events);
    expect(hits.options[0].rows.map(r => [r.kind, r.index, r.time, r.slot])).toEqual([
      ['zeroHit', 0, 1, 2], ['loss', 0, 2, 2], ['zeroHit', 1, 2, 2], ['zeroHit', 2, 3, 2], ['loss', 1, 5, undefined],
    ]);
    expect(hits.options.find(o => o.key === 'damage')?.rows.map(r => r.hp)).toEqual([-32, -150]);
    expect(hits.options.find(o => o.key === 'ricochet')?.rows).toMatchObject([
      { kind: 'zeroHit', index: 1, hp: 0, ammo: 'AP', slot: 2 },
    ]);
  });
  it('displays the two counts independently without creating fake events or applying them to shots', () => {
    const [shots, hits] = recordingColumns(events);
    expect(shots.options.some(o => o.mismatch)).toBe(false);
    expect(hits.options.filter(o => o.mismatch).map(o => [o.key, o.rows.length, o.reported])).toEqual([
      ['ricochet', 1, 0], ['zero', 3, 6],
    ]);
    for (const incomingReport of [undefined, { zeroHits: 3, ricochets: 1 }]) {
      expect(recordingColumns({ ...events, incomingReport })[1].options.some(o => o.mismatch)).toBe(false);
    }
    const empty = { shots: [], losses: [] };
    expect(recordingColumns(empty)).toEqual([]);
    const [onlyReport] = recordingColumns({ ...empty, incomingReport: events.incomingReport });
    expect(onlyReport.kind).toBe('loss');
    expect(onlyReport.options[0].rows).toEqual([]);
    expect(onlyReport.options.find(o => o.key === 'zero')).toMatchObject({ mismatch: true, rows: [], reported: 6 });
  });
});
