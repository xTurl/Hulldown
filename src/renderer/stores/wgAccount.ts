import { computed, ref, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import { language } from '../i18n';
import type { WgCommand, WgConnection } from '../../shared/types/wg-account';
import { useConfigStore } from './config';
import { useScanStore } from './scan';

const messages = {
  unavailable: 'Account linking is unavailable in this build.',
  failed: 'Could not refresh WG data. Check your connection and try again.',
  expired: 'Your WG session expired. Connect again to resume syncing.',
  wrongPlayer: 'The WG account does not match the selected player. Sign in with the correct account.',
  timeout: 'Sign-in timed out. Try again.',
  blocked: 'Sign-in was cancelled or could not be completed.',
  unauthorized: 'WG denied access. Check your Wargaming sessions before reconnecting.',
  removal: 'Could not remove the saved session from this device. Try removing it again.',
  storage: 'Could not access the saved session. Unlock your system keyring or remove the saved session.',
};

export const useWgAccount = defineStore('wgAccount', () => {
  const config = useConfigStore();
  const scan = useScanStore();
  const owner = computed(() => config.config?.accountId ? config.config.region + ':' + config.config.accountId : '');
  const state = shallowRef<WgConnection>({ linked: false });
  const busy = ref<WgCommand>();
  const data = computed(() => state.value.snapshot);
  const garage = computed(() => data.value?.garage ? new Set(data.value.garage.map(t => t.id)) : null);
  const message = computed(() => {
    if (state.value.issue) return messages[state.value.issue];
    if (state.value.revocation === 'active') return 'WG still allowed private access after logout. End the application session in Wargaming Account Management now.';
    if (state.value.revocation === 'unconfirmed') return 'Disconnected locally. Could not confirm that WG revoked access. Check Sessions in Wargaming Account Management.';
    return undefined;
  });
  let generation = 0;
  let lastAttempt = 0;
  let scanPending = false;

  function expire() {
    if (!state.value.expiresAt || state.value.expiresAt > Date.now()) return;
    generation++;
    busy.value = undefined;
    state.value = { linked: false, issue: 'expired' };
  }

  watch(() => state.value.expiresAt, (expires, _, cleanup) => {
    if (!expires) return;
    const timer = setTimeout(expire, Math.max(0, expires - Date.now()));
    cleanup(() => clearTimeout(timer));
  }, { flush: 'sync' });

  async function run(command: WgCommand) {
    expire();
    if (!owner.value || (busy.value && command !== 'cancel' && command !== 'disconnect')) return;
    if (command === 'sync' && !state.value.linked) return;
    const seq = ++generation;
    scanPending = false;
    if (command === 'disconnect' || state.value.revocation) state.value = { linked: false };
    busy.value = command;
    lastAttempt = Date.now();
    try {
      const result = await window.api.wgAccount(owner.value, command, language.value);
      if (seq === generation) {
        state.value = result;
        expire();
      }
    } catch {
      if (seq === generation) state.value = command === 'disconnect'
        ? { linked: false, issue: 'storage' } : { linked: false, issue: 'failed' };
    } finally {
      if (seq === generation) busy.value = undefined;
    }
  }

  watch(owner, () => {
    generation++;
    scanPending = false;
    busy.value = undefined;
    state.value = { linked: false };
    if (owner.value) void run('restore');
  }, { flush: 'sync', immediate: true });
  watch(language, () => void run('sync'));
  watch([() => scan.battlesVersion, busy], ([version, command], [previous], cleanup) => {
    if (!state.value.linked) return;
    // A long-running sync may have fetched credits before the new battle.
    if (version !== previous) scanPending = true;
    if (!scanPending || command) return;
    const timer = setTimeout(() => void run('sync'), Math.max(1000, lastAttempt + 30000 - Date.now()));
    cleanup(() => clearTimeout(timer));
  });
  return { state, busy, data, garage, message, run, expire };
});
