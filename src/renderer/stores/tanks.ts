import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { Tank } from '../../shared/types';
import { friendlyWgError } from '../../shared/utils/wgErrors';

export const useTanksStore = defineStore('tanks', () => {
  const tankList = ref<Tank[]>([]);
  const loading = ref(false);
  let generation = 0;
  const error = ref<string | null>(null);

  async function fetchTankList(force = false) {
    const request = ++generation;
    loading.value = true;
    error.value = null;
    try {
      const result = await window.api.getTankList(force);
      if (request === generation) tankList.value = result;
    } catch (e) {
      if (request !== generation) return;
      console.error('[tanks:list]', e);
      error.value = friendlyWgError(e, 'Failed to load tank list');
    } finally {
      if (request === generation) loading.value = false;
    }
  }

  function reset() {
    generation++;
    loading.value = false;
    tankList.value = [];
    error.value = null;
  }

  return { tankList, loading, error, fetchTankList, reset };
});
