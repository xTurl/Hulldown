import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useScanStore } from '../renderer/stores/scan';
import { useToastStore } from '../renderer/stores/toast';

const noChange = { added: 0, skipped: 0, backfilled: 0, errors: 0 };
beforeEach(() => setActivePinia(createPinia()));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Replay poller', () => {
  it('distinguishes partial imports, folder errors and a successful retry', async () => {
    const scanReplays = vi.fn()
      .mockResolvedValueOnce({ ...noChange, added: 2, pending: 1, errors: 1, errorFiles: ['bad.wotreplay'] })
      .mockRejectedValueOnce(new Error('ENOENT: /missing/replays'))
      .mockResolvedValueOnce(noChange);
    vi.stubGlobal('window', { api: { scanReplays } });
    const store = useScanStore();
    const before = store.battlesVersion;
    await store.scan(true);
    expect(store.battlesVersion).toBeGreaterThan(before);
    expect(store.partial).toBe(true);
    expect(store.error).toContain('2 added (1 pending)');
    expect(store.error).toContain('1 unreadable file');
    expect(store.error).toContain('bad.wotreplay');
    await store.scan();
    expect(store.partial).toBe(false);
    expect(store.error).toMatch(/folder not found/i);
    await store.scan();
    expect(store.error).toBe('');
  });
  it('shows only the latest manual scan and resets its expiry without recounting unverified files', () => {
    vi.useFakeTimers();
    const toast = useToastStore();
    toast.scan({ ...noChange, added: 2, pending: 1, unverified: 3 });
    vi.advanceTimersByTime(2000);
    toast.scan({ ...noChange, added: 3, pending: 2, backfilled: 1, unverified: 3 });
    vi.advanceTimersByTime(3100);
    expect(toast.toasts).toHaveLength(1);
    expect(toast.toasts[0].message).toContain('3 added (2 pending) · 1 updated · 3 skipped');
    vi.advanceTimersByTime(2000);
    expect(toast.toasts).toHaveLength(0);
    toast.scan({ ...noChange, added: 1 });
    expect(toast.toasts[0].message).toContain('1 added');
    useScanStore().resetStatus();
    expect(toast.toasts).toHaveLength(0);
  });
  it('removes a stale pending count when the next scan completes the import', async () => {
    vi.useFakeTimers();
    const toast = useToastStore();
    toast.success('Drill started');
    toast.scan({ ...noChange, added: 1, pending: 1 });
    vi.advanceTimersByTime(1000);
    toast.scan({ ...noChange, pending: 0, backfilled: 1 });
    expect(toast.toasts.map(t => t.message)).toEqual(['Drill started', '0 added (0 pending) · 1 updated']);
    toast.scan({ ...noChange, added: 1, pending: 1 });
    vi.stubGlobal('window', { api: { scanReplays: vi.fn().mockResolvedValue({ ...noChange, backfilled: 1 }) } });
    await useScanStore().scan(true);
    expect(toast.toasts.map(t => t.message)).toEqual(['Drill started']);
  });
  it('removes earlier scan notifications on failure without leaking technical exceptions', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { api: { scanReplays: vi.fn().mockRejectedValue(new Error('RangeError: SQL')) } });
    const toast = useToastStore();
    toast.scan({ ...noChange, added: 1 });
    const store = useScanStore();
    await store.scan();
    expect(toast.toasts).toHaveLength(0);
    expect(store.error).toMatch(/import failed/i);
    expect(store.error).not.toContain('RangeError');
  });
  it('queues an explicit full rescan even when a poll is running', async () => {
    const scanReplays = vi.fn().mockResolvedValue(noChange);
    vi.stubGlobal('window', { api: { scanReplays } });
    const store = useScanStore();
    const poll = store.scan(true);
    void store.scan(false, true);
    void store.scan();
    await poll;
    expect(scanReplays.mock.calls).toEqual([[false], [true]]);
  });
  it('rejects stale results from the previous account after a switch', async () => {
    const scanReplays = vi.fn().mockResolvedValue({ ...noChange, errors: 3, unverified: 2 });
    vi.stubGlobal('window', { api: { scanReplays } });
    const store = useScanStore();
    const poll = store.scan(true);
    store.resetStatus();
    await poll;
    expect(store.lastScan).toBe(0);
    expect(store.unverified).toBe(0);
    expect(store.error).toBe('');
  });
  it('refreshes for counter updates and otherwise leaves cached views alone', async () => {
    const scanReplays = vi.fn().mockResolvedValue(noChange);
    vi.stubGlobal('window', { api: { scanReplays } });
    const store = useScanStore();
    await store.scan();
    const start = store.battlesVersion;
    await store.scan(true);
    expect(store.battlesVersion).toBe(start);
    scanReplays.mockResolvedValueOnce({ ...noChange, countersChanged: true, unverified: 2 });
    await store.scan(true);
    expect(store.battlesVersion).toBe(start + 1);
    expect(store.unverified).toBe(2);
  });
});

it('traces an overlapping poll, a stale result and refresh across local midnight',async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026,11,28,23,59));
  const diagnosticEvent=vi.fn().mockResolvedValue(true);
  vi.stubGlobal('window',{api:{scanReplays:vi.fn().mockResolvedValue(noChange),diagnosticEvent}});
  const store=useScanStore();
  const first=store.scan(true);
  void store.scan(true);
  store.resetStatus();
  await first;
  await store.scan(true);
  await store.scan(true);
  const old=store.battlesVersion;
  vi.setSystemTime(new Date(2026,11,29,0,1));
  await store.scan(true);
  expect(store.battlesVersion).toBe(old+1);
  expect(diagnosticEvent.mock.calls.map(args=>args[0])).toEqual(expect.arrayContaining([
    'scan-request','scan-skipped','scan-stale','scan-applied','scan-unchanged','day-change',
  ]));
});
