import { ref, shallowRef, watch, type Ref } from 'vue';
import type { CreditHistory, HistoryAction } from '../../../shared/types/economy';

export function useBalanceHistory(owner: Ref<string>, sync: () => void) {
  const history = shallowRef<CreditHistory>();
  const failed = ref<HistoryAction>();
  const busy = ref<HistoryAction>();
  const confirmErase = ref(false);
  let request = 0;

  async function load(action: HistoryAction = 'read') {
    // Writes return a fresh history. A background read must never supersede one
    // or clear an error that requires an explicit retry.
    if (!owner.value || (busy.value && busy.value !== 'read')) return;
    const id = ++request;
    busy.value = action;
    try {
      const response = await window.api.creditHistory(owner.value, action);
      if (id !== request) return;
      history.value = response;
      if (action !== 'read' || failed.value === 'read') failed.value = undefined;
      if (!response.enabled) confirmErase.value = false;
      if (action === 'enable') sync();
    } catch {
      if (id === request && (action !== 'read' || !failed.value)) failed.value = action;
    } finally {
      if (id === request) busy.value = undefined;
    }
  }

  watch(owner, () => {
    request++;
    history.value = failed.value = busy.value = undefined;
    confirmErase.value = false;
    void load();
  }, { immediate: true, flush: 'sync' });

  return { history, confirmErase, busy, failed, load };
}
