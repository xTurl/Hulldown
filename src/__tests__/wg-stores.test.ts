import { nextTick } from 'vue';
import { useWgAccount } from '../renderer/stores/wgAccount';
import { useConfigStore } from '../renderer/stores/config';
import { useCreditGoals } from '../renderer/stores/creditGoals';
import { useScanStore } from '../renderer/stores/scan';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { usePlayerStore } from '../renderer/stores/player';
import { useTanksStore } from '../renderer/stores/tanks';

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the newest profile after overlapping loads and ignores failures from an old account', async () => {
  const first = Promise.withResolvers<unknown>();
  const getPlayerInfo = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce({ accountId: 2 });
  vi.stubGlobal('window', { api: { getPlayerInfo } });
  const player = usePlayerStore();
  const older = player.fetchPlayerInfo();
  expect(player.loading).toBe(true);
  await player.fetchPlayerInfo(true);
  first.reject(new Error('offline'));
  await older;
  expect(getPlayerInfo.mock.calls).toEqual([[false], [true]]);
  expect(player.playerInfo).toEqual({ accountId: 2 });
  expect(player.error).toBeNull();
  expect(player.loading).toBe(false);
  player.reset();
  expect(player.playerInfo).toBeNull();
});

it('preserves the tank list on a failed refresh and drops an outstanding result on reset', async () => {
  const last = Promise.withResolvers<unknown>();
  const getTankList = vi.fn().mockResolvedValueOnce([{ tankId: 71 }])
    .mockRejectedValueOnce(new Error('EAI_AGAIN')).mockReturnValueOnce(last.promise);
  vi.stubGlobal('window', { api: { getTankList } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const tanks = useTanksStore();
  await tanks.fetchTankList();
  await tanks.fetchTankList(true);
  expect(tanks.error).toMatch(/Wargaming is unreachable/);
  expect(tanks.tankList).toEqual([{ tankId: 71 }]);
  const pending = tanks.fetchTankList();
  expect(tanks.error).toBeNull();
  tanks.reset();
  last.resolve([{ tankId: 72 }]);
  await pending;
  expect(tanks.tankList).toEqual([]);
  expect(tanks.loading).toBe(false);
});

it('uses WG credits exactly once, refreshes after a scan and returns to local tracking on disconnect', async () => {
  vi.useFakeTimers();
  const linked = (credits: number) => ({ linked: true, snapshot: { credits, garage: [{ id: 21 }] } });
  const wgAccount = vi.fn().mockResolvedValueOnce({ linked: false }).mockResolvedValueOnce(linked(0))
    .mockResolvedValueOnce(linked(900)).mockResolvedValueOnce({ linked: false });
  vi.stubGlobal('window', { api: {
    getConfig: () => ({ accountId: 7, region: 'EU' }), wgAccount,
    creditGoals: async () => ({ opening: 100, balance: 150, net: 50, monitor: 5, goals: [{ id: 5, name: 'Tank' }] }),
  } });
  const wg = useWgAccount();
  const credits = useCreditGoals();
  await useConfigStore().loadConfig();
  await nextTick();
  expect(credits.plan?.balance).toBe(150);
  await wg.run('sync');
  expect(wgAccount).toHaveBeenCalledTimes(1);
  await wg.run('connect');
  expect(credits.plan?.balance).toBe(0);
  expect(wg.garage?.has(21)).toBe(true);
  useScanStore().invalidateBattles();
  await nextTick();
  await vi.advanceTimersByTimeAsync(30000);
  expect(credits.plan?.balance).toBe(900);
  await wg.run('disconnect');
  expect(wg.garage).toBeNull();
  expect(credits.plan?.balance).toBe(150);
  expect(credits.pinned?.name).toBe('Tank');
  expect(wgAccount.mock.calls.map(args => args[1])).toEqual(['restore', 'connect', 'sync', 'disconnect']);
});

it('immediately clears private data on account change and ignores the earlier sync', async () => {
  const late = Promise.withResolvers<unknown>();
  const getConfig = vi.fn().mockReturnValueOnce({ accountId: 1, region: 'EU' }).mockReturnValue({ accountId: 2, region: 'EU' });
  const linked = { linked: true, snapshot: { credits: 500 } };
  const wgAccount = vi.fn().mockResolvedValueOnce(linked).mockReturnValueOnce(late.promise).mockResolvedValue({ linked: false });
  vi.stubGlobal('window', { api: { getConfig, wgAccount } });
  const wg = useWgAccount();
  await useConfigStore().loadConfig();
  expect(wg.data?.credits).toBe(500);
  const old = wg.run('sync');
  await useConfigStore().loadConfig();
  expect(wg.data).toBeUndefined();
  late.resolve(linked);
  await old;
  expect(wg.data).toBeUndefined();
  expect(wg.state.linked).toBe(false);
});

it.each([
  ['confirmed', undefined, undefined],
  ['unconfirmed', undefined, 'Could not confirm'],
  ['active', undefined, 'still allowed private access'],
  ['confirmed', 'removal', 'Could not remove'],
] as const)('presents the disconnect result %s with local issue %s and clears it on a new login', async (revocation, issue, warning) => {
  const pending = Promise.withResolvers<unknown>();
  const wgAccount = vi.fn().mockResolvedValueOnce({ linked: true, snapshot: { credits: 500 } })
    .mockResolvedValueOnce({ linked: false, revocation, issue }).mockReturnValueOnce(pending.promise);
  vi.stubGlobal('window', { api: { getConfig: () => ({ accountId: 7, region: 'EU' }), wgAccount } });
  const wg = useWgAccount();
  await useConfigStore().loadConfig();
  expect(wg.message).toBeUndefined();
  await wg.run('disconnect');
  expect(wg.data).toBeUndefined();
  expect(wg.state.revocation).toBe(revocation);
  if (warning) expect(wg.message).toContain(warning);
  else expect(wg.message).toBeUndefined();
  await wg.run('sync');
  expect(wgAccount).toHaveBeenCalledTimes(2);
  const next = wg.run(issue ? 'disconnect' : 'connect');
  expect(wg.state.revocation).toBeUndefined();
  pending.resolve({ linked: false });
  await next;
});

it('hides private data immediately even if the disconnect bridge fails', async () => {
  const pending = Promise.withResolvers<unknown>();
  const wgAccount = vi.fn().mockResolvedValueOnce({ linked: true, expiresAt: Date.now() + 60000,
    snapshot: { credits: 1234, garage: [{ id: 5 }] } }).mockReturnValueOnce(pending.promise);
  vi.stubGlobal('window', { api: { getConfig: () => ({ accountId: 9, region: 'EU' }), wgAccount } });
  const wg = useWgAccount();
  await useConfigStore().loadConfig();
  expect(wg.garage?.has(5)).toBe(true);
  const leaving = wg.run('disconnect');
  expect(wg.data).toBeUndefined();
  pending.reject(new Error('unavailable'));
  await leaving;
  expect(wg.garage).toBeNull();
  expect(wg.message).toMatch(/saved session/);
});

it('expires an active private view and rejects a late response from an earlier refresh', async () => {
  vi.useFakeTimers();
  const response = { linked: true, expiresAt: Date.now() + 4000, snapshot: { credits: 500 } };
  const pending = Promise.withResolvers<unknown>();
  const wgAccount = vi.fn().mockResolvedValueOnce(response).mockReturnValueOnce(pending.promise);
  vi.stubGlobal('window', { api: { getConfig: () => ({ accountId: 9, region: 'EU' }), wgAccount } });
  const wg = useWgAccount();
  await useConfigStore().loadConfig();
  const sync = wg.run('sync');
  await wg.run('sync');
  expect(wgAccount).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(4000);
  expect(wg.data).toBeUndefined();
  pending.resolve(response);
  await sync;
  expect(wg.state).toEqual({ linked: false, issue: 'expired' });
});

it('allows no requests before setup and keeps account data out of a failed restore', async () => {
  const wgAccount = vi.fn().mockRejectedValue(new Error('private'));
  vi.stubGlobal('window', { api: { getConfig: () => ({ accountId: 1, region: 'EU' }), wgAccount } });
  const wg = useWgAccount();
  await wg.run('connect');
  expect(wgAccount).not.toHaveBeenCalled();
  await useConfigStore().loadConfig();
  expect(wg.state).toEqual({ linked: false, issue: 'failed' });
});

it('coalesces repeated scans and discards a late failure after logout', async () => {
  vi.useFakeTimers();
  const { language } = await import('../renderer/i18n');
  const prior = language.value;
  const delayed = Promise.withResolvers<unknown>();
  const wgAccount = vi.fn().mockResolvedValueOnce({ linked: true }).mockReturnValueOnce(delayed.promise)
    .mockResolvedValue({ linked: false });
  vi.stubGlobal('window', { api: { getConfig: () => ({ accountId: 7, region: 'EU' }), wgAccount } });
  const wg = useWgAccount();
  await useConfigStore().loadConfig();
  const scan = useScanStore();
  scan.invalidateBattles();
  await nextTick();
  scan.invalidateBattles();
  await nextTick();
  language.value = prior === 'en' ? 'pl' : 'en';
  await nextTick();
  expect(wgAccount).toHaveBeenCalledTimes(2);
  await wg.run('disconnect');
  delayed.reject(new Error('stale'));
  language.value = prior;
  scan.invalidateBattles();
  await nextTick();
  await vi.advanceTimersByTimeAsync(30000);
  expect(wg.state).toEqual({ linked: false });
  expect(wgAccount).toHaveBeenCalledTimes(3);
});
