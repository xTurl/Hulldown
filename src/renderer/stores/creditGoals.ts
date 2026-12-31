import { computed, ref, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import type { CreditAction, CreditOverview } from '../../shared/types/economy';
import { creditVehicles, garageRows, hourlyEarners } from '../utils/wallet';
import { useConfigStore } from './config';
import { useWgAccount } from './wgAccount';
import { useScanStore } from './scan';

export const useCreditGoals = defineStore('creditGoals', () => {
  const config = useConfigStore();
  const scan = useScanStore();
  const owner = computed(() => config.config?.accountId ? config.config.region + ':' + config.config.accountId : '');
  const wg = useWgAccount();
  const overview = shallowRef<CreditOverview>();
  const local = computed(() => overview.value?.plan);
  const vehicles = computed(() => overview.value?.vehicles ?? []);
  const premiumBattleAt = computed(() => overview.value?.premiumBattleAt);
  const garage = computed(() => garageRows(wg.data?.garage ?? null, vehicles.value));
  const owned = computed(() => garage.value?.flatMap(t => t.result ? [{ ...t.result, name: t.name }] : []));
  const reservePicks = computed(() => hourlyEarners(owned.value ?? []));
  const earners = computed(() => {
    const candidates = owned.value ?? [...creditVehicles(vehicles.value).values()];
    // Goals need the best return per battle, regardless of the garage display order.
    return candidates.filter(t => t.battles >= 5 && t.net > 0)
      .sort((a, b) => b.net / b.battles - a.net / a.battles || b.battles - a.battles).slice(0, 3);
  });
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
      overview.value = result;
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
    overview.value = undefined;
    failed.value = saving.value = false;
    void refresh();
  }, { immediate: true, flush: 'sync' });
  watch(() => !!wg.data, linked => {
    if (linked && !plan.value) void refresh();
  });
  watch(() => scan.battlesVersion, () => {
    if (plan.value || wg.data || failed.value) void refresh();
  });
  return { plan, garage, earners, reservePicks, premiumBattleAt, needsBalance, pinned, failed, saving, apply, refresh };
});
