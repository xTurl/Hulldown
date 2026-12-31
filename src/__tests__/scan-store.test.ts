import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { useConfigStore } from '../renderer/stores/config';
import { useCreditGoals } from '../renderer/stores/creditGoals';
import { useScanStore } from '../renderer/stores/scan';
import { useToastStore } from '../renderer/stores/toast';

const noChange = { added: 0, skipped: 0, backfilled: 0, errors: 0 };
beforeEach(() => setActivePinia(createPinia()));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Monitor credit goals', () => {
  const plan = { vehicles: [], plan: {
    monitor: 1, goals: [{ id: 1, name: 'Tank', target: 2000 }],
    since: 1, opening: 1000, balance: 1000, net: 0, battles: 0,
  } };
  it('updates the pinned balance on a late report, including while a change is being saved', async () => {
    const save = Promise.withResolvers<typeof plan>();
    const creditGoals = vi.fn().mockResolvedValueOnce(plan).mockReturnValueOnce(save.promise)
      .mockResolvedValue({ vehicles: [], plan: { ...plan.plan, balance: 1450, net: 450, battles: 1 } });
    const scanReplays = vi.fn().mockResolvedValue({ ...noChange, backfilled: 1 });
    vi.stubGlobal('window', { api: { creditGoals, scanReplays, getConfig: () => ({ accountId: 7, region: 'EU' }) } });
    await useConfigStore().loadConfig();
    const store = useCreditGoals();
    await nextTick();
    expect(store.pinned?.name).toBe('Tank');
    const saving = store.apply({ type: 'monitor', id: 1 });
    await useScanStore().scan(true);
    await nextTick();
    expect(creditGoals).toHaveBeenCalledTimes(2);
    save.resolve(plan);
    await saving;
    expect(creditGoals).toHaveBeenLastCalledWith('EU:7', { type: 'status' });
    expect(store.plan?.balance).toBe(1450);
    expect(store.pinned?.name).toBe('Tank');
  });
  it('ignores a pending balance refresh after switching players', async () => {
    const old = Promise.withResolvers<typeof plan>();
    const creditGoals = vi.fn().mockResolvedValueOnce(plan).mockReturnValueOnce(old.promise).mockResolvedValue({ plan: null, vehicles: [] });
    const getConfig = vi.fn().mockReturnValueOnce({ accountId: 7, region: 'EU' }).mockReturnValue({ accountId: 8, region: 'EU' });
    vi.stubGlobal('window', { api: { creditGoals, getConfig } });
    await useConfigStore().loadConfig();
    const store = useCreditGoals();
    await nextTick();
    useScanStore().invalidateBattles();
    await nextTick();
    expect(creditGoals).toHaveBeenCalledTimes(2);
    await useConfigStore().loadConfig();
    expect(creditGoals).toHaveBeenLastCalledWith('EU:8', { type: 'status' });
    old.resolve(plan);
    await nextTick();
    expect(store.plan).toBeNull();
    expect(store.pinned).toBeUndefined();
  });
});

describe('Replay poller', () => {
  it('keeps a dismissed warning in the header across polls until the issue changes or the user retries', async () => {
    const partial = { ...noChange, errors: 9, errorFiles: ['bad.wotreplay'] };
    const scanReplays = vi.fn().mockResolvedValue(partial);
    vi.stubGlobal('window', { api: { scanReplays } });
    const store = useScanStore();
    await store.scan();
    store.dismissError();
    scanReplays.mockResolvedValueOnce({ ...partial, added: 1 });
    await store.scan(true);
    expect(store.errorDismissed).toBe(true);
    expect(store.partial).toBe(true);
    expect(store.error).toContain('1 added');
    await store.scan();
    expect(store.errorDismissed).toBe(false);
    store.dismissError();
    scanReplays.mockResolvedValueOnce({ ...partial, errorFiles: ['other.wotreplay'] });
    await store.scan(true);
    expect(store.errorDismissed).toBe(false);
    store.dismissError();
    scanReplays.mockResolvedValueOnce({ ...partial, errors: 10, errorFiles: ['other.wotreplay'] });
    await store.scan(true);
    expect(store.errorDismissed).toBe(false);
  });
  it('shows folder failures again after recovery or a profile change', async () => {
    const scanReplays = vi.fn().mockRejectedValue(new Error('ENOENT'));
    vi.stubGlobal('window', { api: { scanReplays } });
    const store = useScanStore();
    await store.scan(true);
    store.dismissError();
    await store.scan(true);
    expect(store.errorDismissed).toBe(true);
    scanReplays.mockResolvedValueOnce(noChange);
    await store.scan(true);
    await store.scan(true);
    expect(store.errorDismissed).toBe(false);
    store.dismissError();
    store.resetStatus();
    await store.scan(true);
    expect(store.errorDismissed).toBe(false);
  });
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
