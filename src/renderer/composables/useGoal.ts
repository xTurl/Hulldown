import { tr } from '../i18n';
import { uiEvent } from '../diagnostics';
import { computed, ref, shallowRef, watch } from 'vue';
import { defineStore, storeToRefs } from 'pinia';
import { useConfigStore } from '../stores/config';
import { useScanStore } from '../stores/scan';
import { useToastStore } from '../stores/toast';
import { date } from '../utils/format';
import type { DrillAction, DrillRun, Goal } from '../../shared/types/drill';

function readLegacy(key: string): (Goal & { since: number }) | undefined {
  try {
    const g = JSON.parse(localStorage.getItem(key) || 'null');
    if (
      g &&
      ['opening', 'damage', 'assist'].includes(g.kind) &&
      Number.isFinite(g.target) &&
      Number.isSafeInteger(g.since) &&
      [g.name, g.title, g.key, g.instruction].every((s) => typeof s === 'string')
    ) {
      const { name, title, key, instruction, target, kind, since } = g;
      return { name, title, key, instruction, target, kind, since };
    }
  } catch {
    // Invalid legacy preferences never replace the SQLite record.
  }
}

// One observer for all routes, including scans while browsing tanks or settings.
const useTraining = defineStore('training', () => {
  const cfg = useConfigStore();
  const scan = useScanStore();
  const toast = useToastStore();
  const owner = computed(() => (cfg.config?.accountId ? `${cfg.config.region}:${cfg.config.accountId}` : ''));
  const run = shallowRef<DrillRun | null>(null);
  const pin = computed(() => run.value?.goal ?? null);
  const error = ref('');
  let generation = 0;
  let writing = false;
  async function save(action: DrillAction) {
    if (writing || !owner.value) return false;
    writing = action.type !== 'status';
    const version = scan.battlesVersion;
    const request = ++generation;
    const player = owner.value;
    const started = Date.now();
    const trace = (result: 'cancel' | 'error' | 'ok' | 'empty', count = 0) => {
      void uiEvent('drill-view', result, {
        count, total: 5, full: true, version: scan.battlesVersion, durationMs: Date.now() - started,
      });
    };
    try {
      const result = await window.api.training(player, action);
      if (request !== generation || player !== owner.value) {
        trace('cancel');
        return false;
      }
      run.value = result?.archived ? null : result;
      trace(result || action.type === 'clear' ? 'ok' : 'empty', result?.battles.length);
      if (result?.archived) {
        toast.show(
          tr('Late report · {0} drill from {1} saved in Drill history in Coach.', result.goal.name, date.format(result.battles.at(-1)!.playedAt)),
          'info',
          9000,
        );
      }
      error.value = '';
      writing = false;
      // A scan during a write must not cancel the user's confirmation. Read
      // any reports that arrived during the write once the new drill is saved.
      if (action.type === 'start' && scan.battlesVersion !== version) void refresh();
      if (action.type === 'status' && action.legacy) {
        try {
          localStorage.removeItem('hd-drill:' + player);
        } catch {
          /* SQLite has the original. */
        }
      }
      return true;
    } catch (e) {
      trace(request === generation ? 'error' : 'cancel');
      if (request === generation) {
        writing = false;
        error.value = e instanceof Error ? e.message : 'Drill unavailable. Try again.';
        if (action.type === 'start') {
          await refresh();
        } else if (action.type !== 'status') {
          toast.error(error.value);
          void refresh();
        }
      }
      return false;
    }
  }
  function refresh(): Promise<boolean> | undefined {
    if (owner.value) return save({ type: 'status', legacy: readLegacy('hd-drill:' + owner.value) });
  }
  watch(
    owner,
    () => {
      generation++;
      writing = false;
      run.value = null;
      error.value = '';
      refresh();
    },
    { immediate: true, flush: 'sync' },
  );
  watch(
    () => scan.battlesVersion,
    () => {
      if (error.value || run.value) refresh();
    },
  );
  return { run, pin, save, error, refresh };
});

export function useGoal() {
  const store = useTraining();
  return { ...storeToRefs(store), save: store.save, refresh: store.refresh };
}
