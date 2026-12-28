import { watch, onActivated, onDeactivated } from 'vue';
import { useScanStore } from '../stores/scan';

/**
 * Reloads a view's battle-derived data when the central battle database
 * version changes (scan, public sync, day rollover or player switch).
 *
 * Active views reload immediately; kept-alive (deactivated) views defer the
 * reload until they are activated again, so no work happens in the background.
 *
 * Call markSeen when a route change already triggers a fresh query.
 */
export function useBattlesInvalidation(reload: () => void) {
  const scanStore = useScanStore();
  let seenVersion = scanStore.battlesVersion;
  let active = true;

  function checkAndReload() {
    if (seenVersion === scanStore.battlesVersion) return;
    seenVersion = scanStore.battlesVersion;
    reload();
  }

  watch(() => scanStore.battlesVersion, () => {
    if (active) checkAndReload();
  });

  onActivated(() => {
    active = true;
    checkAndReload();
  });

  onDeactivated(() => {
    active = false;
  });

  function markSeen() {
    seenVersion = scanStore.battlesVersion;
  }

  return { markSeen };
}
