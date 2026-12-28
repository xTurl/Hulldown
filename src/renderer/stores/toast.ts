import { defineStore } from 'pinia';
import { ref } from 'vue';
import { scanSummary } from './scan-summary';
import type { ReplayScanResult } from '../../shared/types';

export interface Toast {
  id: number;
  message: string;
  type: 'info' | 'success' | 'error';
}

const DEFAULT_DURATION_MS = 5000;

let nextId = 1;

export const useToastStore = defineStore('toast', () => {
  const toasts = ref<Toast[]>([]);
  let latestScan: { id: number; result: ReplayScanResult; timer: ReturnType<typeof setTimeout> } | undefined;

  function add(message: string, type: Toast['type']) {
    const id = nextId++;
    toasts.value.push({ id, message, type });
    if (toasts.value.length > 2) dismiss(toasts.value[0].id);
    return id;
  }

  function show(message: string, type: Toast['type'] = 'info', durationMs = DEFAULT_DURATION_MS) {
    const id = add(message, type);
    setTimeout(() => dismiss(id), durationMs);
  }

  function clearScan() {
    if (latestScan) dismiss(latestScan.id);
  }

  function scan(result: ReplayScanResult) {
    const previous = latestScan?.result;
    const existing = toasts.value.find(t => t.id === latestScan?.id);
    // Pending is a subset of new imports. Unverified files can recur,
    // so only show the latest count for those.
    const totals = {
      ...result,
      added: result.added + (previous?.added ?? 0),
      pending: (result.pending ?? 0) + (previous?.pending ?? 0),
      backfilled: result.backfilled + (previous?.backfilled ?? 0),
    };
    const message = scanSummary(totals);
    if (existing) existing.message = message;
    if (latestScan) clearTimeout(latestScan.timer);
    const id = existing?.id ?? add(message, 'info');
    latestScan = { id, result: totals, timer: setTimeout(() => dismiss(id), DEFAULT_DURATION_MS) };
  }

  function error(message: string)   { show(message, 'error', 8000); }
  function success(message: string) { show(message, 'success'); }

  function dismiss(id: number) {
    if (latestScan?.id === id) {
      clearTimeout(latestScan.timer);
      latestScan = undefined;
    }
    toasts.value = toasts.value.filter(t => t.id !== id);
  }

  return { toasts, show, error, success, dismiss, scan, clearScan };
});
