import { createPinia, setActivePinia, disposePinia } from 'pinia';
import { effectScope, nextTick } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useGoal } from '../renderer/composables/useGoal';
import { usePersonalReserves } from '../renderer/composables/usePersonalReserves';
import { useWgAccount } from '../renderer/stores/wgAccount';
import { useConfigStore } from '../renderer/stores/config';
import { useScanStore } from '../renderer/stores/scan';

const getConfig = () => ({ accountId: 7, region: 'EU' });
beforeEach(() => {
  const pinia = createPinia();
  setActivePinia(pinia);
  return () => disposePinia(pinia);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('confirms one drill replacement before applying a scan that finished during the save', async () => {
  const goal = { key: 'test', name: 'Tank', kind: 'damage' as const, target: 2000, title: 'Damage', instruction: 'Test' };
  const replaced = { id: 2, goal, battles: [] };
  const write = Promise.withResolvers<unknown>();
  const training = vi.fn().mockResolvedValueOnce({ id: 1, goal, battles: [] })
    .mockReturnValueOnce(write.promise).mockResolvedValue({ ...replaced, battles: [{ id: 10 }] });
  vi.stubGlobal('window', { api: { training, getConfig } });
  await useConfigStore().loadConfig();
  const { run, save } = useGoal();
  await nextTick();
  const saved = save({ type: 'start', goal, reference: null, confirmed: { id: 1, attempts: 0 } });
  useScanStore().invalidateBattles();
  await nextTick();
  expect(training).toHaveBeenCalledTimes(2);
  write.resolve(replaced);
  expect(await saved).toBe(true);
  await nextTick();
  expect(training.mock.calls.map(([, action]) => action.type)).toEqual(['status', 'start', 'status']);
  expect(run.value).toMatchObject({ id: 2, battles: [{ id: 10 }] });
});

it('expires known personal reserve timers offline and keeps untimed bonuses until disconnect', async () => {
  vi.useFakeTimers();
  const syncedAt = Date.now();
  const snapshot = { syncedAt, reserves: [10000, 30000, null].map((ms, id) => ({
    id, count: 1, label: 'Bonus ' + id, state: 'ACTIVE', expires: ms && syncedAt + ms,
  })) };
  const wgAccount = vi.fn().mockResolvedValueOnce({ linked: true, snapshot })
    .mockResolvedValueOnce({ linked: true, snapshot, issue: 'failed' }).mockResolvedValue({ linked: false });
  vi.stubGlobal('window', { api: { getConfig, wgAccount } });
  await useConfigStore().loadConfig();
  const wg = useWgAccount();
  const scope = effectScope();
  const reserves = scope.run(usePersonalReserves)!;
  await nextTick();
  expect(reserves.value).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(10000);
  expect(reserves.value).toHaveLength(2);
  await wg.run('sync');
  expect(reserves.value).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(20000);
  expect(reserves.value?.map(r => r.label)).toEqual(['Bonus 2']);
  await wg.run('disconnect');
  expect(reserves.value).toBeUndefined();
  scope.stop();
});
