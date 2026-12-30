import { nextTick, ref } from 'vue';
import { describe, expect, it } from 'vitest';
import { mapView, useReplayCamera, zoomAt } from '../renderer/composables/useReplayCamera';
import type { MapPoint } from '../shared/types/battle-map';

describe('replay map navigation', () => {
  it('keeps the cursor over the same map point through fractional wheel steps', () => {
    const cursor = { x: .23, y: .72 };
    const initial = mapView(2, .4, .25);
    const next = zoomAt(initial, cursor, -75);
    expect(next.scale).toBeGreaterThan(2);
    expect(next.scale).toBeLessThan(3);
    for (const axis of ['x', 'y'] as const) {
      const point = (initial.origin[axis] + cursor[axis]) / initial.scale;
      expect(point * next.scale - next.origin[axis]).toBeCloseTo(cursor[axis]);
    }
    const restored = zoomAt(next, cursor, 75);
    expect(restored.scale).toBeCloseTo(2);
    expect(restored.origin.x).toBeCloseTo(initial.origin.x);
    expect(restored.origin.y).toBeCloseTo(initial.origin.y);
  });

  it('clamps a drag to the map edges and resets the origin at full size', () => {
    expect(mapView(4, -2, 8).origin).toEqual({ x: 0, y: 3 });
    const edge = mapView(2, 1, 0);
    expect(zoomAt(edge, { x: 0, y: 1 }, 150).origin.x).toBeCloseTo(Math.SQRT2 - 1);
    expect(zoomAt(edge, { x: 1, y: 0 }, 300)).toEqual(mapView(1, 0, 0));
    const max = mapView(8, 7, 7);
    expect(zoomAt(max, { x: 1, y: 1 }, -300)).toEqual(max);
    expect(zoomAt(max, { x: 1, y: 1 }, -300, 10)).toEqual(mapView(10, 9, 9));
  });

  it('holds through sighting gaps and lets a manual pan take over until the next preset', async () => {
    const tank = ref<MapPoint | undefined>({ x: .6, y: .8 });
    const camera = useReplayCamera(() => tank.value);
    camera.zoom.value = true;
    await nextTick();
    expect(camera.scale.value).toBe(2);
    expect(camera.origin.value).toEqual({ x: .7, y: 1 });
    tank.value = undefined;
    await nextTick();
    expect(camera.origin.value).toEqual({ x: .7, y: 1 });
    tank.value = { x: .5, y: .5 };
    await nextTick();
    expect(camera.origin.value).toEqual({ x: .5, y: .5 });
    camera.navigate(mapView(4, .3, 2));
    tank.value = { x: .1, y: .1 };
    await nextTick();
    expect(camera.origin.value).toEqual({ x: .3, y: 2 });
    expect(camera.scale.value).toBe(4);
    camera.zoom.value = false;
    expect(camera.scale.value).toBe(1);
    expect(camera.origin.value).toEqual({ x: 0, y: 0 });
    camera.zoom.value = true;
    await nextTick();
    expect(camera.origin.value).toEqual({ x: 0, y: 0 });
  });
});
