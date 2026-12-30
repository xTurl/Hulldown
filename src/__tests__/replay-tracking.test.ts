import { computed, ref } from 'vue';
import { describe, expect, it } from 'vitest';
import { useReplayTracking } from '../renderer/composables/useReplayTracking';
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
    expect(markers.value).toEqual([]);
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
    expect(t.markers.value.map(v => v.id)).toEqual([2]);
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
