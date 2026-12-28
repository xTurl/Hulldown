import { uiEvent } from '../diagnostics';
import { ref } from 'vue';
import { friendlyWgError } from '../../shared/utils/wgErrors';

// Player and tank data share the public sync lifecycle. A retry keeps the last
// successful value visible. A player switch invalidates all pending responses.
export function useWgResource<T>(
  initial: () => T,
  fetchData: (force: boolean) => Promise<T>,
  channel: string,
  fallback: string,
) {
  const data = ref<T>(initial());
  const loading = ref(false);
  const error = ref<string | null>(null);
  let generation = 0;

  async function load(force = false) {
    const code = channel === 'player:info' ? 'player-loaded' : 'vehicles-loaded';
    const request = ++generation;
    loading.value = true;
    error.value = null;
    try {
      const result = await fetchData(force);
      if (request === generation) data.value = result;
      const count = Array.isArray(result) ? result.length : undefined;
      void uiEvent(code, request !== generation ? 'cancel' : count === 0 || !result ? 'empty' : 'ok', {count});
    } catch (e) {
      void uiEvent(code, request !== generation ? 'cancel' : 'error');
      if (request !== generation) return;
      console.error(`[${channel}]`, e);
      error.value = friendlyWgError(e, fallback);
    } finally {
      if (request === generation) loading.value = false;
    }
  }

  function reset() {
    generation++;
    loading.value = false;
    data.value = initial();
    error.value = null;
  }

  return { data, loading, error, load, reset };
}
