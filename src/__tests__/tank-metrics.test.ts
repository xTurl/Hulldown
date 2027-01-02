import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { effectScope, nextTick, ref } from 'vue';
import { useTankThumbnails } from '../renderer/composables/useTankThumbnails';
import { useConfigStore } from '../renderer/stores/config';
import { useTankPresentation } from '../renderer/stores/tankPresentation';
import { useTanksStore } from '../renderer/stores/tanks';
import { romanTier } from '../shared/utils/vehicles';
import type { ReplayTankStat, Tank, TankComparison, TrainingStats } from '../shared/types';
import {
  comparableDamage, compareValues, difference, formatMetric, practiceDrop, tankHistory, tankMatches, tankMetrics, tankPeriod,
  tankPeriodLabel, tankWindow,
} from '../renderer/utils/tankMetrics';

const tank: Tank = {
  tankId: 1, name: 'Leopard 1', nation: 'germany', tier: 10, type: 'mediumTank', isPremium: false,
  battles: 126, wins: 75, winRate: 59.5, wn8: 1523, wnx: 1754, hasExpectedValues: true,
  avgDamage: 2264, avgDamageAssisted: 431, avgDamageAssistedTrack: 221, avgDamageBlocked: 110,
  avgFrags: 1.03, avgSpots: 2.8, survivalRate: 41.3, avgXp: 841,
};
const reports: ReplayTankStat = {
  tankName: 'Leopard 1', tankKey: 'germany:G89', battles: 8, reports: 8, wins: 5, losses: 3, draws: 0,
  winRate: 62.5, wn8: 1557, wnx: 1557, hasExpectedValues: true, survivalRate: 37.5,
  avgDamage: 2294, avgKills: 1.35, avgSpots: 0.75, avgAssist: 0, avgBlocked: 127, netCredits: -8736, bestMastery: 3,
};

describe('tank metrics', () => {
  it('resolves replay variants and ignores client metadata from an old folder', async () => {
    setActivePinia(createPinia());
    const config = useConfigStore();
    config.config = { accountId: 1, username: 'Test', region: 'EU', replaysDir: 'old', autoRefresh: false, hasClaudeApiKey: false };
    const stale = Promise.withResolvers<unknown>();
    const vehicle = { key: 'germany-G04_PzVI_Tiger_I', tankId: 529, tier: 7 };
    const load = vi.fn().mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce({ vehicles: [vehicle], flags: { germany: 'image' }, mastery: { 4: 'badge' } });
    vi.stubGlobal('window', { api: { getTankPresentation: load } });
    try {
      const models = useTankPresentation();
      config.config.replaysDir = 'new';
      await vi.waitFor(() => expect(models.vehicle(undefined, 529)).toEqual(vehicle));
      stale.resolve({ vehicles: [], flags: {}, mastery: {} });
      await nextTick();
      expect(models.tier('germany:G04_PzVI_Tiger_I_v2')).toBe(7);
      expect(models.vehicle('frontline:multiple')).toBeUndefined();
      expect(models.data?.mastery[4]).toBe('badge');
      config.config.replaysDir = '';
      await nextTick();
      expect(models.data).toBeUndefined();
      expect(models.vehicle(vehicle.key)).toBeUndefined();
    } finally { vi.unstubAllGlobals(); }
  });

  it('reuses overlapping thumbnails only while the game folder stays the same', async () => {
    setActivePinia(createPinia());
    const config = useConfigStore();
    config.config = { accountId: 1, username: 'Test', region: 'EU', replaysDir: 'game', autoRefresh: false, hasClaudeApiKey: false };
    const load = vi.fn().mockResolvedValueOnce({ 'uk-A': 'a', 'uk-B': 'b' })
      .mockResolvedValueOnce({ 'uk-C': 'c' }).mockResolvedValueOnce({});
    vi.stubGlobal('window', { api: { getTankThumbnails: load } });
    const keys = ref(['uk-A', 'uk-B']);
    const scope = effectScope();
    try {
      const images = scope.run(() => useTankThumbnails(() => keys.value))!;
      await vi.waitFor(() => expect(images.value).toEqual({ 'uk-A': 'a', 'uk-B': 'b' }));
      keys.value = ['uk-B', 'uk-C'];
      await vi.waitFor(() => expect(images.value).toEqual({ 'uk-B': 'b', 'uk-C': 'c' }));
      expect(load).toHaveBeenLastCalledWith(['uk-C']);
      config.config.replaysDir = 'archive';
      await vi.waitFor(() => expect(images.value).toEqual({}));
      expect(load).toHaveBeenLastCalledWith(['uk-B', 'uk-C']);
    } finally {
      scope.stop();
      vi.unstubAllGlobals();
    }
  });

  it('batches unique image keys, tolerates missing models and ignores late pages', async () => {
    setActivePinia(createPinia());
    const stale = Promise.withResolvers<Record<string, string>>();
    const load = vi.fn().mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce({ 'france-EBR': 'image' }).mockRejectedValueOnce(new Error('Missing package'));
    vi.stubGlobal('window', { api: { getTankThumbnails: load } });
    const keys = ref(['uk-A']);
    const scope = effectScope();
    try {
      const images = scope.run(() => useTankThumbnails(() => keys.value))!;
      keys.value = ['france:EBR', 'france:EBR', '../other', ...Array.from({ length: 50 }, (_, i) => 'uk-T' + i)];
      await vi.waitFor(() => expect(images.value).toEqual({ 'france:EBR': 'image' }));
      expect(load.mock.calls.map(([batch]) => batch.length)).toEqual([1, 50, 1]);
      expect(load.mock.calls[1][0][0]).toBe('france-EBR');
      stale.resolve({ 'uk-A': 'old' });
      keys.value.reverse();
      await nextTick();
      expect(images.value).toEqual({ 'france:EBR': 'image' });
      expect(load).toHaveBeenCalledTimes(3);
    } finally {
      scope.stop();
      vi.unstubAllGlobals();
    }
  });

  it('formats all eleven tiers and keeps missing or invalid levels unknown', () => {
    expect(Array.from({ length: 11 }, (_, i) => romanTier(i + 1)))
      .toEqual(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']);
    for (const level of [0, -1, null, undefined, 3.5, 12]) expect(romanTier(level)).toBe('—');
  });
  it('uses the same assist definition for career and replay data and preserves measured zeros', () => {
    expect(tankMetrics(tank).avgAssist).toBe(652);
    expect(tankMetrics(reports)).toMatchObject({ avgAssist: 0, avgSpots: 0.75, tracking: null, radio: null, avgXp: null });
    expect(formatMetric('avgAssist', 0)).toBe('0');
  });
  it('excludes approximate ratings from comparisons but still shows a real zero', () => {
    expect(tankMetrics({ ...tank, hasExpectedValues: false })).toMatchObject({ wn8: null, wnx: tank.wnx });
    expect(tankMetrics({ ...reports, wn8: 0 }).wn8).toBe(0);
    expect(difference('wn8', null, 1128)).toBe('—');
    expect(difference('wn8', 0, 1128)).toBe('-1128');
  });
  it('shows signed differences, percentage points and no negative zero', () => {
    expect(difference('winRate', 59.6, 60)).toBe('-0.4 pp');
    expect(difference('survivalRate', 62, 37.5)).toBe('+24.5 pp');
    expect(difference('avgKills', 1.24, 1.13)).toBe('+0.11');
    expect(difference('avgKills', 1, 1.001)).toBe('0.00');
  });
});

describe('tank filters', () => {
  it('always places missing values after known data in either sorting direction', () => {
    const values = [null, 1220, 0, 1580];
    expect([...values].sort((a, b) => compareValues(a, b, true))).toEqual([0, 1220, 1580, null]);
    expect([...values].sort((a, b) => compareValues(a, b, false))).toEqual([1580, 1220, 0, null]);
    expect(compareValues('T-9', 'T-10', true)).toBeLessThan(0);
  });
  it('ranks an exact result first for Enter, ignores accents and excludes the second tank', () => {
    const tanks = [
      { ...tank, tankId: 2, name: 'Leopard 1 Prototype', battles: 600 }, tank,
      { ...tank, tankId: 3, name: 'Škoda T 56' },
    ];
    expect(tankMatches(tanks, 'Leopard 1')[0].tankId).toBe(1);
    expect(tankMatches(tanks, 'leopard-1', 1).map(t => t.tankId)).toEqual([2]);
    expect(tankMatches(tanks, 'skodat56')[0].tankId).toBe(3);
  });
});

describe('tank period and battle links', () => {
  it.each([7, 30, 0] as const)('preserves %s days and the exact vehicle variant in Session', days => {
    const period = tankPeriod(String(days));
    expect(period).toBe(days);
    expect(tankHistory(reports.tankKey, period)).toEqual({
      path: '/', query: { period: days || 'all', reports: '1', tank: reports.tankKey },
    });
  });
  it('starts the custom 60-day period at local midnight including today across DST', () => {
    const now = new Date(2026, 3, 10, 23, 45);
    expect(tankWindow(tankPeriod('60'), now)).toEqual({ period: 'all', fromMs: new Date(2026, 1, 10).getTime() });
    expect(now.getHours()).toBe(23);
  });
  it('distinguishes all-time from missing or malformed periods', () => {
    expect(tankPeriodLabel(tankPeriod('0'))).toBe('All time');
    for (const invalid of [undefined, '', null, 'NaN', '31', '-7', ['0']]) {
      expect(tankPeriod(invalid)).toBe(30);
    }
  });
});

describe('career sync', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('discards late WG data after a reset and accepts a new sync', async () => {
    setActivePinia(createPinia());
    const store = useTanksStore();
    let finish!: (tanks: Tank[]) => void;
    const pending = new Promise<Tank[]>(resolve => { finish = resolve; });
    const getTankList = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce([{ ...tank, battles: 140 }]);
    vi.stubGlobal('window', { api: { getTankList } });
    store.tankList = [tank];
    const previous = store.fetchTankList(true);
    store.reset();
    expect(store.tankList).toEqual([]);
    await store.fetchTankList(true);
    finish([tank]);
    await previous;
    expect(store.tankList.map(t => t.battles)).toEqual([140]);
    expect(store.loading).toBe(false);
    expect(store.error).toBeNull();
  });
});

describe('damage drops', () => {
  const prior: TrainingStats = {
    battles: 30, totalDamage: 63000, avgDamage: 2100, avgKills: 1.5, avgAssist: 583,
    earlyDeaths: 2, validLifetime: 28, survivalRate: 34,
  };
  const comparison: TankComparison = {
    key: 'G89', name: 'Leopard 1', baseline: prior,
    recent: { ...prior, battles: 5, totalDamage: 8400, avgDamage: 1680, avgAssist: 700, survivalRate: 40 },
  };
  it('compares damage to the previous sample on the same tank and exposes compensating factors', () => {
    expect(practiceDrop(comparison)).toEqual({
      earlierBattles: 30, earlierDamage: 2100, damageDelta: -420, assistDelta: 117, survivalDelta: 6,
    });
  });
  it.each([
    [2100, 2099, false], [2100, 1800, false], [2100, 1681, false], [2100, 1680, true],
    [500, 351, false], [500, 350, true], [0, 0, false],
    [1000, 800.4, false], [1000, 800, true], [500, 350.2, false],
  ])('screens %f vs %f for both absolute and relative drops', (before, after, eligible) => {
    const drop = practiceDrop({
      ...comparison, baseline: { ...prior, avgDamage: Math.round(before), totalDamage: before * prior.battles },
      recent: { ...comparison.recent, avgDamage: Math.round(after), totalDamage: after * comparison.recent.battles },
    });
    expect(!!drop).toBe(eligible);
  });
  it('requires a drop and a minimum sample in both periods', () => {
    expect(comparableDamage({ ...comparison, recent: prior })).toBe(true);
    expect(comparableDamage({ ...comparison, recent: { ...prior, battles: 4 } })).toBe(false);
    expect(comparableDamage({ ...comparison, baseline: { ...prior, battles: 4 } })).toBe(false);
    expect(practiceDrop({ ...comparison, recent: prior })).toBeNull();
    expect(practiceDrop({ ...comparison, recent: { ...comparison.recent, battles: 4 } })).toBeNull();
    expect(practiceDrop({ ...comparison, baseline: { ...prior, battles: 4 } })).toBeNull();
  });
});
