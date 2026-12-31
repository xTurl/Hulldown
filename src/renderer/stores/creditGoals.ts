import { computed, ref, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import type { CreditAction, CreditPlan } from '../../shared/types/economy';
import { useConfigStore } from './config';
import { useWgAccount } from './wgAccount';
import { useScanStore } from './scan';

export const useCreditGoals = defineStore('creditGoals', () => {
  const config = useConfigStore();
  const scan = useScanStore();
  const owner = computed(() => config.config?.accountId ? config.config.region + ':' + config.config.accountId : '');
  const wg = useWgAccount();
  const local = shallowRef<CreditPlan | null>();
  // A WG balance may already include every imported report. Never add net twice.
  const plan = computed(() => local.value && wg.data
    ? { ...local.value, balance: wg.data.credits }
    : local.value);
  const needsBalance = computed(() => local.value?.since === 0 && !wg.data);
  const pinned = computed(() => plan.value?.goals.find(g => g.id === plan.value?.monitor));
  const failed = ref(false);
  const saving = ref(false);
  let generation = 0;

  async function apply(action: CreditAction) {
    if (!owner.value || saving.value) return false;
    const request = ++generation;
    const version = scan.battlesVersion;
    saving.value = action.type !== 'status';
    try {
      const result = await window.api.creditGoals(owner.value, action);
      if (request !== generation) return false;
      local.value = result;
      failed.value = false;
      return true;
    } catch {
      if (request === generation) failed.value = true;
      return false;
    } finally {
      if (request === generation) {
        saving.value = false;
        if (version !== scan.battlesVersion) void refresh();
      }
    }
  }

  const refresh = () => apply({ type: 'status' });
  watch(owner, () => {
    generation++;
    local.value = undefined;
    failed.value = saving.value = false;
    void refresh();
  }, { immediate: true, flush: 'sync' });
  watch(() => scan.battlesVersion, () => {
    if (plan.value || failed.value) void refresh();
  });
  return { plan, needsBalance, pinned, failed, saving, apply, refresh };
});
