import { effectScope, nextTick, ref, toRef } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { mapView } from '../renderer/composables/useReplayCamera';
import { useReplayLayers } from '../renderer/composables/useReplayLayers';
import { useReplayTracking } from '../renderer/composables/useReplayTracking';
import { lastSeenLabels } from '../renderer/utils/replay-labels';
import type { BattleMap } from '../shared/types/battle-map';

describe('replay layer controls', () => {
  it('keeps changes in the current replay during a storage outage and saves them on the next successful edit', async () => {
    let offline = true;
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem(key: string) {
        if (offline) throw new Error('Storage disabled');
        return storage.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (offline) throw new Error('Storage disabled');
        storage.set(key, value);
      },
    });
    const scope = effectScope();
    try {
      const layers = scope.run(useReplayLayers)!;
      expect(layers).toMatchObject({ guns: true, hits: true, shots: true });
      layers.guns = false;
      await nextTick();
      expect(layers.guns).toBe(false);
      expect(scope.run(useReplayLayers)?.guns).toBe(true);

      offline = false;
      layers.hits = false;
      await nextTick();
      expect(scope.run(useReplayLayers)).toMatchObject({ guns: false, hits: false, shots: true });
    } finally {
      scope.stop();
      vi.unstubAllGlobals();
    }
  });

  it('keeps a hidden enemy selected through a gap and restores the live marker even with old sightings disabled', () => {
    const map: BattleMap = {
      status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [], incoming: [],
      route: [[{ time: 0, x: .5, y: .5 }, { time: 12, x: .5, y: .5 }]],
      contacts: [{ name: 'IS-7', samples: [
        { time: 1, x: .3, y: .5, minimapUntil: 3 }, { time: 8, x: .7, y: .5, minimapUntil: 12 },
      ] }],
    };
    vi.stubGlobal('localStorage', { getItem: () => '{"lastKnown":false,"timers":true}', setItem: vi.fn() });
    const scope = effectScope();
    try {
      const layers = scope.run(useReplayLayers)!;
      const time = ref(2);
      const t = useReplayTracking(map, time, 12, ref(undefined), toRef(layers, 'lastKnown'));
      t.selectTank(1);
      time.value = 4;
      expect(t.markers.value).toEqual([]);
      expect(t.recent.value).toMatchObject([{ number: 1, lastSeen: 3 }]);
      expect(t.later.value).toBe(8);
      layers.lastKnown = true;
      expect(t.markers.value).toMatchObject([{ id: 1, x: .3, lastSeen: 3 }]);
      expect(t.observation.value).toBeUndefined();
      layers.lastKnown = false;
      time.value = 8;
      expect(t.markers.value).toMatchObject([{ id: 1, x: .7, lastSeen: undefined }]);
      expect(t.observation.value).toMatchObject({ id: 1, x: .7 });
      expect(t.recent.value).toEqual([]);
    } finally {
      scope.stop();
      vi.unstubAllGlobals();
    }
  });
});

describe('last sighting timers', () => {
  it('clips all four sides after panning and keeps the timer beside the visible tank', () => {
    // At 4× this view shows x from 1/4 to 1/2 and y from 1/2 to 3/4.
    const view = mapView(4, 1, 2);
    const tank = { id: 1, x: .3125, y: .6875, lastSeen: 6 };
    const labels = lastSeenLabels([
      tank, { ...tank, id: 2, x: .249 }, { ...tank, id: 3, x: .501 },
      { ...tank, id: 4, y: .499 }, { ...tank, id: 5, y: .751 },
    ], undefined, view);
    expect(labels).toMatchObject([{ id: 1, lastSeen: 6 }]);
    // The projected marker is at (125, 375) on the 500-unit field.
    const distance = Math.hypot(labels[0].x - 125, labels[0].y - 375);
    expect(distance).toBeGreaterThan(15);
    expect(distance).toBeLessThan(30);
  });

  it.each(['left', 'right'])('uses the %s side when it covers one vehicle and all other sides cover two', side => {
    const tank = { id: 1, x: .5, y: .5, lastSeen: 10 };
    const markers = [
      tank, { id: 2, x: .5, y: .54 }, { id: 3, x: .5, y: .55 },
      { id: 4, x: .5, y: .46 }, { id: 5, x: .5, y: .45 },
      { id: 6, x: .55, y: .5 }, { id: 7, x: .56, y: .5 },
      { id: 8, x: .45, y: .5 },
    ];
    if (side === 'right') for (const marker of markers) marker.x = 1 - marker.x;
    const labels = lastSeenLabels(markers, undefined, mapView(1, 0, 0));
    expect(labels).toMatchObject([{ id: 1, lastSeen: 10 }]);
    expect(labels[0].y).toBeCloseTo(250);
    if (side === 'left') expect(labels[0].x).toBeLessThan(250);
    else expect(labels[0].x).toBeGreaterThan(250);
  });
});
