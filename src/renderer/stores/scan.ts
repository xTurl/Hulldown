import { uiEvent } from '../diagnostics';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useToastStore } from './toast';
import { scanSummary } from './scan-summary';

function failureMessage(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  if (/ENOENT|ENOTDIR/.test(message)) return 'Replay folder not found. Check the saved path.';
  if (/EACCES|EPERM/.test(message)) return 'Cannot read the replay folder. Check its permissions.';
  if (/^Choose a replay folder/.test(message)) return message;
  return 'Replay import failed. Retry the scan to refresh your history.';
}

export const useScanStore = defineStore('scan', () => {
  const toast = useToastStore();
  const scanning = ref(false);
  const background = ref(false);
  const error = ref('');
  const partial = ref(false);
  const lastScan = ref(0);
  const unverified = ref(0);
  let generation = 0;
  let queued = false;
  let queuedFull = false;
  function resetStatus() {
    generation++;
    toast.clearScan();
    error.value = '';
    partial.value = false;
    lastScan.value = 0;
    unverified.value = 0;
    queued = queuedFull = false;
  }
  // Reload derived results on import, account changes, public sync and day rollover.
  const battlesVersion = ref(1);
  function invalidateBattles() {
    battlesVersion.value++;
  }

  async function scan(quiet = false, full = false) {
    const info = { auto: quiet, full, version: battlesVersion.value };
    if (scanning.value) {
      void uiEvent(!quiet || full ? 'scan-queued' : 'scan-skipped', 'skip', info);
      if (!quiet || full) queued = true;
      queuedFull ||= full;
      return;
    }
    const request = generation;
    const start = Date.now();
    void uiEvent('scan-request', 'start', info);
    background.value = quiet;
    scanning.value = true;
    try {
      const result = await window.api.scanReplays(full);
      if (request !== generation) {
        void uiEvent('scan-stale', 'cancel', info);
        return;
      }
      if (!quiet || result.unverified) unverified.value = result.unverified ?? 0;
      const now = new Date();
      const changedDay = new Date(lastScan.value).toDateString() !== now.toDateString();
      if (lastScan.value && changedDay) void uiEvent('day-change','ok');
      lastScan.value = now.getTime();
      partial.value = result.errors > 0;
      error.value = partial.value ? scanSummary(result) : '';
      if (partial.value || !quiet || result.added || result.backfilled) toast.clearScan();
      if (changedDay || result.added || result.backfilled || result.countersChanged || !quiet) invalidateBattles();
      void uiEvent(info.version === battlesVersion.value ? 'scan-unchanged' : 'scan-applied',
        partial.value ? 'warn' : 'ok', { ...info, count: result.added + result.backfilled,
          version: battlesVersion.value, durationMs: Date.now() - start });
      return result;
    } catch (e) {
      if (request !== generation) {
        void uiEvent('scan-stale', 'cancel', info);
        return;
      }
      toast.clearScan();
      partial.value = false;
      void uiEvent('scan-request','error', info);
      error.value = failureMessage(e);
    } finally {
      scanning.value = false;
      background.value = false;
      if (queued) {
        queued = false;
        const allFiles = queuedFull;
        queuedFull = false;
        void scan(false, allFiles);
      }
    }
  }

  return {
    unverified,
    resetStatus,
    scanning,
    background,
    error,
    partial,
    summary: scanSummary,
    lastScan,
    battlesVersion,
    invalidateBattles,
    scan,
  };
});
