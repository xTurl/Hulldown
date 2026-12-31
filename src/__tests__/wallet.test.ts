import { balanceChanges } from '../renderer/components/economy/balance';
import { afterEach, expect, it } from 'vitest';
import { estimatePurchase, hourlyEarners, garageRows, personalReserves, premiumStatus } from '../renderer/utils/wallet';
import { language } from '../renderer/i18n';
import { DAY } from '../shared/utils/time';
import type { WgSnapshot } from '../shared/types/wg-account';

const syncedAt = Date.UTC(2026, 11, 31, 12);
const wallet: WgSnapshot = {
  syncedAt, credits: 0, gold: null, bonds: null, freeXp: null,
  isPremium: null, premiumUntil: null, garage: null, reserves: null,
};
afterEach(() => { language.value = 'en'; });

it('separates reported expiry, active status, a past bonus and unavailable WoT status', () => {
  const premiumUntil = syncedAt + 63 * DAY;
  expect(premiumStatus({ ...wallet, premiumUntil })).toContain('63 days');
  expect(premiumStatus({ ...wallet, isPremium: true, premiumUntil: syncedAt - DAY })).toContain('Premium active');
  expect(premiumStatus({ ...wallet, isPremium: true })).toContain('Premium active');
  expect(premiumStatus({ ...wallet, isPremium: false, premiumUntil })).toContain('Check WoT');
  expect(premiumStatus(wallet)).toContain('Check WoT');
  language.value = 'pl';
  expect(premiumStatus({ ...wallet, isPremium: true, premiumUntil })).toContain('63 dni');
  expect(premiumStatus({ ...wallet, premiumUntil: syncedAt + DAY })).toContain('1 dzień');
  expect(premiumStatus({ ...wallet, isPremium: false }, syncedAt - DAY)).toContain('W bitwie z 30 gru 2026');
});

it('matches only owned IDs, recovers local names and preserves real numeric tank names', () => {
  const vehicle = { name: 'Local', tankId: 919191, key: 'local', net: 500, battles: 5, timed: 5, timedNet: 500, seconds: 900 };
  const vehicles = [vehicle, { ...vehicle, tankId: 404, name: 'Sold' }];
  const garage = [
    { id: 1280273, name: null }, { id: 1280305, name: '#1280305' }, { id: 919191, name: null },
    { id: 49, name: null }, { id: 333333, name: '121' }, { id: 444444, name: ' ' },
  ];
  expect(garageRows(garage, vehicles)?.map(r => r.name)).toEqual(['Local', '121', 'Type 59']);
  expect(garageRows([], vehicles)).toEqual([]);
  expect(garageRows(null, vehicles)).toBeUndefined();
});

it('omits unlabelled, used, expired and empty reserves while keeping the last active copy', () => {
  const reserve = { label: 'XP', count: 10, state: 'INACTIVE' as const, expires: null, credits: false };
  const rows = personalReserves({ ...wallet, reserves: [
    { ...reserve, id: 13461, label: null, count: 94 }, { ...reserve, id: 13616, label: ' ' },
    { ...reserve, id: 12908, label: null, state: 'ACTIVE' },
    { ...reserve, id: 1, count: 0 }, { ...reserve, id: 2, state: 'USED' },
    { ...reserve, id: 3, expires: syncedAt }, { ...reserve, id: 4 },
    { ...reserve, id: 5, credits: true, label: 'Credits' },
    { ...reserve, id: 6, count: 0, state: 'ACTIVE', expires: syncedAt + 90000 },
  ] });
  expect(rows?.map(r => r.id)).toEqual([6, 5, 4]);
  expect(rows?.reduce((sum, r) => sum + r.count, 0)).toBe(20);
  expect(personalReserves(wallet)).toBeUndefined();
});

it('combines equivalent WG reserve IDs without changing the snapshot or mixing timers and states', () => {
  const label = '+50% do kredytów zdobywanych w bitwie na 1 godz.';
  const stock = { label, count: 61, state: 'INACTIVE' as const, expires: null, credits: true };
  const snapshot: WgSnapshot = { ...wallet, reserves: [
    { ...stock, id: 1 },
    { ...stock, id: 2, count: 1, label: '  +50%\u00a0 do kredytów zdobywanych w bitwie na 1 godz. ' },
    { ...stock, id: 3, count: 0, state: 'ACTIVE' },
    { ...stock, id: 4, count: 3, expires: syncedAt + 60000 },
    { ...stock, id: 5, count: 2, label: label.replace('50%', '100%') },
    { ...stock, id: 6, state: 'USED' },
    { ...stock, id: 7, expires: syncedAt },
  ] };
  const rows = personalReserves(snapshot);
  expect(rows?.map(r => [r.id, r.count])).toEqual([[3, 0], [4, 3], [1, 62], [5, 2]]);
  expect(personalReserves(snapshot)).toEqual(rows);
  expect(snapshot.reserves?.[0].count).toBe(61);
});

it('compares measured daily changes to battle income and keeps zero-balance transactions', () => {
  const at = new Date(2026, 2, 15, 12).getTime();
  const readings = [
    { at, credits: 500, net: 0, battles: 0 },
    { at: at + 1, credits: 600, net: 100, battles: 1 },
    { at: at + 2, credits: 600, net: 0, battles: 0 },
    { at: at + 3, credits: 0, net: 0, battles: 0 },
    { at: at + DAY, credits: 50, net: -30, battles: 1 },
  ];
  expect(balanceChanges(readings, true).map(r => [r.change, r.net, r.other])).toEqual([[50,-30,80],[-500,100,-600]]);
  expect(balanceChanges(readings, false).map(r => r.other)).toEqual([80,-600,0,0]);
});

it('plans whole battles and play time and picks the best timed earner for reserves', () => {
  const t = { tankId: 1, name: 'One', key: 'a', battles: 6, net: 600, timed: 5, timedNet: 500, seconds: 1500 };
  expect(estimatePurchase(501, t)).toEqual({ count: 6, minutes: 30 });
  expect(estimatePurchase(501, { ...t, timed: 4 })).toEqual({ count: 6, minutes: null });
  const picks = hourlyEarners([t, { ...t, timed: 1, seconds: 60 }, { ...t, seconds: 1200, name: 'Two' },
    { ...t, timedNet: -100 }, { ...t, seconds: 0 }]);
  expect(picks.map(r => [r.name, r.hourly])).toEqual([['Two',1500],['One',1200]]);
});
