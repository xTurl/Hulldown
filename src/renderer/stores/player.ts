import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { PlayerInfo } from '../../shared/types';
import { friendlyWgError } from '../../shared/utils/wgErrors';

export const usePlayerStore = defineStore('player', () => {
  const playerInfo = ref<PlayerInfo | null>(null);
  const loading = ref(false);
  let generation = 0;
  const error = ref<string | null>(null);

  async function fetchPlayerInfo(force = false) {
    const request = ++generation;
    loading.value = true;
    error.value = null;
    try {
      const result = await window.api.getPlayerInfo(force);
      if (request === generation) playerInfo.value = result;
    } catch (e) {
      if (request !== generation) return;
      console.error('[player:info]', e);
      error.value = friendlyWgError(e, 'Failed to load player data');
    } finally {
      if (request === generation) loading.value = false;
    }
  }

  function reset() {
    generation++;
    loading.value = false;
    playerInfo.value = null;
    error.value = null;
  }

  return { playerInfo, loading, error, fetchPlayerInfo, reset };
});
