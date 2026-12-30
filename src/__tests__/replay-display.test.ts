import { describe, expect, it } from 'vitest';
import { activeRecordingRow } from '../renderer/utils/replay-focus';
import { hitAmmo, withAmmo } from '../renderer/utils/shot-effects';
import type { BattleMap } from '../shared/types/battle-map';
import { replayTimeline } from '../shared/utils/replay-timeline';

describe('incoming ammunition on the replay map', () => {
  const hit = { time: 2, lost: 100, x: .5, y: .5 };
  const map: BattleMap = {
    status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [],
    route: [[{ time: 0, x: .5, y: .5 }, { time: 4, x: .5, y: .5 }]],
    incoming: [{ ...hit, lossIndex: 0 }, { ...hit, lossIndex: 2 }],
    events: {
      shots: [],
      losses: [
        { time: 2, lost: 100, ammo: 'AP' },
        { time: 2, lost: 100, ammo: 'HE' },
        { time: 2, lost: 100, ammo: 'HEAT' },
      ],
      zeroHits: [{ time: 2, attacker: { name: 'IS-7' }, ammo: 'APCR' }],
    },
  };

  it('uses the full loss index for simultaneous hits separated by splash damage', () => {
    const timeline = replayTimeline(map);
    const labels = timeline.hits.map(({ index }) => withAmmo('−100 HP', hitAmmo(map, map.incoming[index])));
    expect(labels).toEqual(['−100 HP · AP', '−100 HP · HEAT']);
  });

  it('highlights only the matching log entry when several hits and a shot share a timestamp', () => {
    const timeline = replayTimeline({ ...map, events: { ...map.events!, shots: [{ time: 2, ammo: 'AP' }] } });
    const active = (event: typeof timeline.events[number]) => activeRecordingRow(event, timeline.losses);
    expect(active(timeline.fire[0])).toEqual({ kind: 'shot', index: 0 });
    expect(active(timeline.zeroHits[0])).toEqual({ kind: 'zeroHit', index: 0 });
    expect(active(timeline.hits[0])).toEqual({ kind: 'loss', index: 0 });
    expect(active(timeline.losses[1])).toEqual({ kind: 'loss', index: 1 });
    expect(active(timeline.hits[1])).toEqual({ kind: 'loss', index: 2 });
  });

  it('clears the log highlight between events and for map hits without a recorded loss', () => {
    const timeline = replayTimeline({ ...map, events: undefined });
    expect(activeRecordingRow(timeline.hits[0], timeline.losses)).toBeUndefined();
    expect(activeRecordingRow(timeline.events[0], timeline.losses)).toBeUndefined();
    expect(activeRecordingRow(undefined, timeline.losses)).toBeUndefined();
  });

  it('omits ammo when the loss index is missing or out of range, even if the time and damage match', () => {
    expect(hitAmmo(map, hit)).toBeUndefined();
    expect(hitAmmo(map, { ...hit, lossIndex: 3 })).toBeUndefined();
    expect(hitAmmo({ ...map, events: undefined }, map.incoming[0])).toBeUndefined();
  });
});
