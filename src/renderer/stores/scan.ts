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
    queuedFull = false;
  }
  // Central invalidation counter: bumped whenever the battle database changes
  // (scan found new battles, battles cleared from Settings, player switched).
  // Views record the version they last rendered and reload when it moves —
  // see useBattlesInvalidation.
  const battlesVersion = ref(1);

  function start() {
    scanning.value = true;
  }
  function stop() {
    scanning.value = false;
  }
  function invalidateBattles() {
    battlesVersion.value++;
  }

  async function scan(quiet = false, full = false) {
    if (scanning.value) {
      if (!quiet || full) queued = true;
      queuedFull ||= full;
      return;
    }
    const request = generation;
    background.value = quiet;
    start();
    try {
      const result = await window.api.scanReplays(full);
      if (request !== generation) return;
      if (!quiet || result.unverified) unverified.value = result.unverified ?? 0;
      const now = new Date();
      const changedDay = new Date(lastScan.value).toDateString() !== now.toDateString();
      lastScan.value = now.getTime();
      partial.value = result.errors > 0;
      error.value = partial.value ? scanSummary(result) : '';
      if (partial.value) toast.clearScan();
      if (changedDay || result.added || result.backfilled || result.countersChanged || !quiet) invalidateBattles();
      return result;
    } catch (e) {
      if (request !== generation) return;
      toast.clearScan();
      partial.value = false;
      error.value = failureMessage(e);
    } finally {
      stop();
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
    start,
    stop,
    invalidateBattles,
    scan,
  };
});
