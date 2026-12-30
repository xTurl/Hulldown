import { computed, ref, shallowRef, watchEffect } from 'vue';
import type { MapPoint } from '../../shared/types/battle-map';

// Origin is measured in viewport widths. A point p appears at p * scale - origin.
export interface MapView {
  scale: number;
  origin: MapPoint;
}

const fullMap: MapView = { scale: 1, origin: { x: 0, y: 0 } };
const centre = { x: .5, y: .5 };

export function mapView(scale: number, x: number, y: number): MapView {
  const limit = (n: number) => Math.max(0, Math.min(scale - 1, n));
  return { scale, origin: { x: limit(x), y: limit(y) } };
}

export function zoomAt(view: MapView, cursor: MapPoint, pixels: number, maxScale = 8): MapView {
  // Keep the map point under the cursor fixed, including for fractional trackpad steps.
  const factor = 2 ** Math.max(-1, Math.min(1, -pixels / 300));
  const scale = Math.min(maxScale, view.scale * factor);
  if (scale <= 1 + 1e-6) return fullMap;
  const ratio = scale / view.scale;
  return mapView(scale, (view.origin.x + cursor.x) * ratio - cursor.x, (view.origin.y + cursor.y) * ratio - cursor.y);
}

export function useReplayCamera(target: () => MapPoint | undefined, preset = () => 2) {
  const view = shallowRef(fullMap);
  const following = ref(false);
  const scale = computed(() => view.value.scale);
  const origin = computed(() => view.value.origin);
  function navigate(next: MapView) {
    following.value = false;
    view.value = next;
  }
  const zoom = computed({
    get: () => scale.value > 1,
    set(enabled: boolean) {
      if (!enabled) return navigate(fullMap);
      following.value = true;
    },
  });
  let last = centre;
  watchEffect(() => {
    if (!following.value) return;
    // Keep the camera still during gaps in a vehicle's recorded movement.
    last = target() ?? last;
    const scale = preset();
    view.value = mapView(scale, last.x * scale - .5, last.y * scale - .5);
  });
  return { zoom, scale, origin, navigate };
}
