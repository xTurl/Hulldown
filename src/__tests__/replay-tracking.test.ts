import { computed, nextTick, ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { useReplayLayers } from '../renderer/composables/useReplayLayers';
import { useReplayTracking } from '../renderer/composables/useReplayTracking';
import { lastSeenLabels } from '../renderer/utils/replay-labels';
import type { BattleMap, VehicleContact } from '../shared/types/battle-map';
import { observationTrail, observationWindows, playerAt } from '../shared/utils/replay-positions';

const point = (time: number, x = .4) => ({ time, x, y: .5 });
function vehicle(times: number[], x = .4): VehicleContact {
  return { name: 'Tank', tankId: 7, tankType: 'heavyTank', samples: times.map(t => point(t, x)) };
}

function fixture() {
  const map: BattleMap = {
    status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [], incoming: [],
    route: [[point(0), point(10)]],
    allies: [vehicle([]), { ...vehicle([0, .5, 1, 1.5], .48), destroyedAt: 1 }],
    contacts: [vehicle([1, 1.25, 1.5, 5, 5.25], .6), vehicle([2, 2.25, 2.5], .7)],
  };
  const time = ref(1);
  return { time, ...useReplayTracking(map, time, 10, computed(() => playerAt(map.route, time.value))) };
}

describe('following vehicles during playback', () => {
  it('remembers the timer independently of the markers and ignores invalid layer preferences', async () => {
    let stored = '{"timers":false,"health":"false","unknown":true}';
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_: string, value: string) => { stored = value; },
    });
    try {
      const layers = useReplayLayers();
      expect(layers).toMatchObject({ timers: false, lastKnown: true, health: true });
      layers.route = false;
      layers.lastKnown = false;
      await nextTick();
      expect(JSON.parse(stored)).not.toHaveProperty('unknown');
      expect(useReplayLayers()).toMatchObject({ timers: false, lastKnown: false, route: false });
      stored = '{';
      expect(useReplayLayers()).toMatchObject({ timers: true, lastKnown: true, route: true });
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps sighting times clear of nearby icons and stable when hovering changes the draw order', () => {
    const view = { scale: 1, origin: { x: 0, y: 0 } };
    const lost = { id: 1, x: .5, y: .5, lastSeen: 0 };
    const markers = [lost, { ...lost, id: 2, lastSeen: 3 }, { id: 'A', x: .5, y: .54 }];
    const player = { x: .5, y: .46 };
    const labels = lastSeenLabels(markers, player, view);
    expect(labels).toMatchObject([{ id: 1, lastSeen: 0 }, { id: 2, lastSeen: 3 }]);
    expect(labels[0].x).toBeGreaterThan(250);
    expect(labels[1].x).toBeLessThan(250);
    expect(lastSeenLabels(markers.reverse(), player, view)).toEqual(labels);
  });

  it('keeps timers inside the zoomed field and skips contacts outside the view', () => {
    const tank = { id: 1, x: .5, y: .5, lastSeen: 10 };
    const atCentre = (scale: number) => lastSeenLabels([tank], undefined, {
      scale, origin: { x: (scale - 1) / 2, y: (scale - 1) / 2 },
    });
    expect(atCentre(8)).toEqual(atCentre(1));
    const labels = lastSeenLabels([tank, { ...tank, id: 2, x: .51 }], undefined, { scale: 2, origin: { x: 0, y: 0 } });
    expect(labels).toHaveLength(1);
    expect(labels[0].x).toBeLessThan(490);
    expect(labels[0].y).toBeLessThan(490);
  });

  it('tracks a stationary minimap marker without stretching movement or carrying over gun and HP readings', () => {
    const tank = vehicle([0, .5]);
    tank.samples[0].gunBearing = 75;
    tank.health = { max: 900, readings: [{ time: 0, hp: 700 }] };
    tank.samples.push({ ...point(2, .85), minimapUntil: 4 }, { ...point(4, .87), minimapUntil: 18 },
      { ...point(18, .86), minimapUntil: 20 }, point(22), point(22.5));
    const map: BattleMap = { status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [], incoming: [],
      route: [[point(0), point(30)]], allies: [tank] };
    const time = ref(.1);
    const t = useReplayTracking(map, time, 30, computed(() => playerAt(map.route, time.value)));
    t.selectTank('A');
    expect(t.observation.value).toMatchObject({ gunBearing: 75, hp: { current: 700 } });
    time.value = 3;
    expect(t.markers.value).toHaveLength(1);
    expect(t.markers.value[0]).toMatchObject({ id: 'A', x: .86, minimap: true, hp: undefined, gunBearing: undefined });
    expect(t.support.value?.vehicles[0].x).toBe(.85);
    time.value = 12;
    expect(t.markers.value[0].x).toBe(.87);
    time.value = 19;
    expect(t.trace.value.map(p => p.time)).toEqual([18]);
    time.value = 20;
    expect(t.markers.value).toEqual([]);
    expect(t.later.value).toBe(22);
    time.value = 2;
    expect(t.observation.value?.minimap).toBe(true);
  });

  it('keeps platoon members in allied support and updates HP only on visible markers, including on rewind', () => {
    const enemy = vehicle([0, .25, .5, 2, 2.25]), ally = vehicle([0, .5, 1], .45);
    enemy.health = { max: 1200, readings: [{ time: 0, hp: 1000 }, { time: .12, hp: 500 }, { time: 2, hp: 75 }] };
    ally.platoon = true;
    ally.health = { max: 900, readings: [{ time: 0, hp: 900 }] };
    const map: BattleMap = {
      status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [], incoming: [],
      route: [[point(0), point(3)]], allies: [ally], contacts: [enemy],
    };
    const time = ref(.1);
    const t = useReplayTracking(map, time, 3, computed(() => playerAt(map.route, time.value)));
    t.selectTank(1);
    expect(t.observation.value?.hp?.current).toBe(1000);
    expect(t.markers.value.find(v => v.ally)).toMatchObject({ platoon: true, hp: { current: 900, max: 900 } });
    t.toggleTeam(true);
    expect(t.markers.value.some(v => v.platoon)).toBe(false);
    expect(t.support.value?.nearby).toBe(1);
    time.value = 1;
    expect(t.observation.value).toBeUndefined();
    expect(t.rows.value.find(v => !v.ally)?.hp).toBeUndefined();
    time.value = 2;
    expect(t.observation.value?.hp?.current).toBe(75);
    time.value = .12;
    expect(t.observation.value?.hp?.current).toBe(500);
  });

  it('updates both gun pointers in place and clears the old bearing on reappearance', () => {
    const enemy = vehicle([0, .25, .5, 2, 2.25]), ally = vehicle([0, .5]);
    enemy.samples[0].gunBearing = 0;
    enemy.samples[1].gunBearing = 90;
    ally.samples[0].gunBearing = 245;
    const map: BattleMap = {
      status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [], incoming: [],
      route: [[point(0), point(3)]], allies: [ally], contacts: [enemy],
    };
    const time = ref(0);
    const { markers } = useReplayTracking(map, time, 3, computed(() => undefined));
    const red = () => markers.value.find(v => v.id === 1)!;
    const start = red().x;
    expect(red().gunBearing).toBe(0);
    expect(markers.value.find(v => v.id === 'A')?.gunBearing).toBe(245);
    time.value = .25;
    expect(red()).toMatchObject({ x: start, gunBearing: 90 });
    time.value = 1;
    expect(markers.value).toMatchObject([{ id: 1, lastSeen: .5, gunBearing: undefined, hp: undefined }]);
    time.value = 2;
    expect(red().gunBearing).toBeUndefined();
  });

  it('keeps overlapping icons on their tracks, independently of selection, zoom targets and team switches', () => {
    const enemy = vehicle([0, .25, .5]), ally = vehicle([0, .5, 1]);
    enemy.samples[1].x = .41;
    ally.samples[1].x = .42;
    const map: BattleMap = {
      status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [], incoming: [],
      route: [[point(0), point(1)]], allies: [ally], contacts: [enemy],
    };
    const time = ref(.125);
    const t = useReplayTracking(map, time, 1, computed(() => playerAt(map.route, time.value)));
    for (const marker of t.markers.value) expect(marker.x).toBeCloseTo(.405);
    // Tactical data still uses the latest observation.
    expect(t.contacts.value[0].x).toBe(.4);
    expect(t.support.value?.vehicles[0].x).toBe(.4);
    t.selectTank(1);
    expect(t.markers.value.at(-1)?.id).toBe(1);
    t.toggleTeam(true);
    expect(t.markers.value[0].x).toBeCloseTo(.405);
    time.value = .25;
    expect(t.markers.value[0].x).toBe(.41);
    time.value = 0;
    expect(t.markers.value[0].x).toBe(.4);
  });

  it('pins the same roster slot through a gap, a rewind and another tank of the same model', () => {
    const t = fixture();
    expect(t.rows.value.map(v => v.id)).toEqual(['B', 1, 2]);
    t.selectTank(1);
    expect(t.observation.value).toMatchObject({ id: 1, tankType: 'heavyTank', sector: 'F7' });
    expect(t.observation.value?.distance).toBeCloseTo(200);
    t.time.value = 1.4;
    expect(t.trace.value.map(p => p.time)).toEqual([1, 1.25]);
    t.time.value = 2;
    expect(t.markers.value).toMatchObject([{ id: 2, lastSeen: undefined }, { id: 1, lastSeen: 1.5 }]);
    expect(t.contacts.value.map(c => c.number)).toEqual([2]);
    expect(t.tracked.value?.id).toBe(1);
    expect(t.observation.value).toBeUndefined();
    expect(t.trace.value).toEqual([]);
    expect(t.earlier.value).toBe(1);
    expect(t.later.value).toBe(5);
    t.time.value = t.later.value!;
    expect(t.trace.value.map(p => p.time)).toEqual([5]);
    expect(t.earlier.value).toBe(1);
    expect(t.later.value).toBeUndefined();
    t.time.value = 1;
    expect(t.observation.value?.id).toBe(1);
    t.selectTank(1);
    expect(t.tracked.value).toBeUndefined();
  });

  it('keeps the final point of each sighting until reacquisition or destruction without leaking future positions', () => {
    const enemy = vehicle([1, 1.25, 1.5], .3);
    enemy.samples[2].x = .32;
    enemy.samples.push({ ...point(12, .8), minimapUntil: 25 });
    enemy.health = { max: 900, readings: [{ time: 1, hp: 420 }] };
    enemy.destroyedAt = 90;
    const other = { ...vehicle([], .7), samples: [{ ...point(1, .7), minimapUntil: 3 }], inactiveAt: 8 };
    const map: BattleMap = { status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [], incoming: [],
      route: [[point(0), point(100)]], contacts: [enemy, other] };
    const time = ref(0);
    const t = useReplayTracking(map, time, 100, computed(() => playerAt(map.route, time.value)));
    expect(t.markers.value).toEqual([]);
    time.value = 5;
    expect(t.markers.value).toMatchObject([{ id: 1, lastSeen: 1.5, x: .32 }, { id: 2, lastSeen: 3, x: .7 }]);
    expect(t.contacts.value).toEqual([]);
    expect(t.rows.value.every(r => !r.sector)).toBe(true);
    t.showLastKnown.value = false;
    expect(t.markers.value).toEqual([]);
    expect(t.recent.value.map(p => p.number)).toEqual([1, 2]);
    time.value = 12;
    expect(t.recent.value).toEqual([]);
    expect(t.markers.value).toMatchObject([{ id: 1, x: .8, minimap: true, lastSeen: undefined, hp: undefined }]);
    t.showLastKnown.value = true;
    expect(t.markers.value).toHaveLength(1);
    time.value = 89;
    expect(t.recent.value).toEqual([]);
    expect(t.markers.value).toMatchObject([{ id: 1, lastSeen: 25, x: .8, hp: undefined }]);
    t.toggleTeam(false);
    expect(t.markers.value).toEqual([]);
    t.toggleTeam(false);
    time.value = 90;
    expect(t.markers.value).toEqual([]);
    time.value = 8;
    expect(t.recent.value.map(p => p.number)).toEqual([1]);
    expect(t.markers.value).toMatchObject([{ id: 1, lastSeen: 1.5, x: .32 }]);
    time.value = .9;
    expect(t.markers.value).toEqual([]);
  });

  it('jumps to a recorded window from the full list and keeps layer switches separate from coaching', () => {
    const t = fixture();
    t.time.value = 4;
    expect(t.selectTank(1)).toBe(5);
    t.toggleTeam(true);
    expect(t.tracked.value?.id).toBe(1);
    t.time.value = .2;
    expect(t.support.value?.nearby).toBe(1);
    expect(t.markers.value).toEqual([]);
    t.selectTank('B');
    expect(t.showAllies.value).toBe(true);
    expect(t.observation.value?.id).toBe('B');
    t.time.value = 1;
    expect(t.observation.value).toBeUndefined();
    expect(t.later.value).toBeUndefined();
    t.toggleTeam(true);
    expect(t.tracked.value).toBeUndefined();
    t.toggleTeam(false);
    expect(t.contacts.value).toHaveLength(1);
    expect(t.markers.value).toEqual([]);
    expect(t.selectTank(2)).toBe(2);
    expect(t.showEnemies.value).toBe(true);
  });

  it('respects distinct sampling limits, clip boundaries, jumps, destruction and the 20 second tail', () => {
    const tank = vehicle([0, .5, 1, 1.25, 1.5, 2, 8, 8.25]);
    tank.samples[4].x = .9;
    expect(observationWindows(tank, 1000, true, .1, 6)).toEqual([{ start: .1, end: 1.25 }]);
    expect(observationWindows(tank, 1000, false, 0, 10)).toEqual([{ start: 1, end: 1.25 }, { start: 8, end: 8.25 }]);
    tank.destroyedAt = 1.2;
    expect(observationWindows(tank, 1000, false, 0, 10)).toEqual([{ start: 1, end: 1.2 }]);
    const long = vehicle(Array.from({ length: 121 }, (_, i) => i / 4));
    const windows = observationWindows(long, 1000, false, 0, 30);
    expect(observationTrail(long.samples, 29, windows)[0].time).toBe(9);
    expect(observationTrail(long.samples, 30, windows)).toEqual([]);
  });
});
