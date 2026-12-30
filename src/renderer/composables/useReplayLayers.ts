import { reactive, watch } from 'vue';

const storageKey = 'hd-replay-layers';
const defaults = {
  lastKnown: true, timers: true, health: true, guns: true, route: true,
  radius: true, trail: true, shots: true, hits: true, direction: true,
};
export type ReplayLayers = typeof defaults;

export function useReplayLayers() {
  const layers = reactive({ ...defaults });
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    for (const key of Object.keys(defaults) as (keyof ReplayLayers)[]) {
      if (typeof saved?.[key] === 'boolean') layers[key] = saved[key];
    }
  } catch {
    // Missing storage or invalid preferences leave the default layers visible.
  }
  watch(layers, value => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      // The checkboxes still work for this replay.
    }
  });
  return layers;
}
