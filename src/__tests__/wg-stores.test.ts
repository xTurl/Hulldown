import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { usePlayerStore } from '../renderer/stores/player';
import { useTanksStore } from '../renderer/stores/tanks';

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => {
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
