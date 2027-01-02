import { computed, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import type { TankPresentation } from '../../shared/types/tank-presentation';
import { fieldVehicleById } from '../data/field-vehicles';
import { useConfigStore } from './config';

export const useTankPresentation = defineStore('tank-presentation', () => {
  const config = useConfigStore();
  const data = shallowRef<TankPresentation>();
  watch(() => config.config?.replaysDir, async (dir, _, cleanup) => {
    data.value = undefined;
    if (!dir) return;
    let stale = false;
    cleanup(() => { stale = true; });
    const result = await window.api.getTankPresentation().catch(() => undefined);
    if (!stale) data.value = result;
  }, { immediate: true });

  const byKey = computed(() => new Map(data.value?.vehicles.map(v => [v.key, v])));
  const byId = computed(() => new Map(data.value?.vehicles.map(v => [v.tankId, v])));
  function vehicle(key?: string, tankId?: number | null) {
    const normalized = key?.replace(':', '-');
    const exact = normalized && (byKey.value.get(normalized) ?? byKey.value.get(normalized.replace(/_v\d+$/, '')));
    return exact || (tankId ? byId.value.get(tankId) : undefined);
  }
  function tier(key?: string, tankId?: number | null) {
    return vehicle(key, tankId)?.tier ?? (tankId ? fieldVehicleById.get(tankId)?.tier : undefined);
  }
  return { data, vehicle, tier };
});
