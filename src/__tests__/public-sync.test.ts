import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { friendlyWgError } from '../shared/utils/wgErrors';
import { fetchNews } from '../main/services/news';
import { fetchPatches } from '../main/services/patches';
import { matchesBuild } from '../main/services/updater';
import { getPlayerInfo } from '../main/services/wargaming';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { getPath: () => ':memory:', isPackaged: false },
  ipcMain: { handle: handlers.set.bind(handlers) },
}));
vi.mock('../main/services/config', () => ({ getConfig: () => ({ accountId: 1, region: 'EU' }) }));
vi.mock('better-sqlite3', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  return { default: class extends DatabaseSync {
    constructor() { super(':memory:'); }
    pragma(sql: string) { return this.prepare('PRAGMA ' + sql).get()?.user_version; }
    transaction<T>(operation: () => T) { return operation; }
  } };
});

const owner = { accountId: 1, region: 'EU' };
const stats = { battles: 100, wins: 50, losses: 50, draws: 0, survived_battles: 30, damage_dealt: 150000,
  frags: 100, spotted: 100, dropped_capture_points: 50, xp: 50000 };
const call = (name: string, ...args: unknown[]) => handlers.get(name)!(null, ...args);
const response = (data: unknown) => Response.json({ status: 'ok', data });
const fixtures = (url: string) => {
  if (url.includes('/account/info/'))
    return response({ 1: { account_id: 1, nickname: 'One', statistics: { all: { ...stats, battles: 1000 } } } });
  if (url.includes('/tanks/stats/')) return response({ 1: [{ tank_id: 71, all: stats }] });
  if (url.includes('/encyclopedia/vehicles/')) return response({ 71: { tank_id: 71, name: 'Tank', tag: 'Tank' } });
  if (url.includes('/wn8exp.json'))
    return response([{ IDNum: 71, expDamage: 1500, expSpot: 1, expDef: .5, expFrag: 1, expWinRate: 50 }]);
  throw new Error('Unexpected public request');
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('public sync through IPC', () => {
  let cache: typeof import('../main/services/cache');
  beforeEach(async () => {
    vi.resetModules();
    cache = await import('../main/services/cache');
    const { registerHandlers } = await import('../main/ipc/handlers');
    registerHandlers();
    vi.stubGlobal('fetch', fixtures);
  });
  afterEach(() => cache.closeDb());

  it('uses WG totals and rounds combined assistance once for lists, details and comparisons', async () => {
    const { buildTank } = await import('../main/services/wg-data');
    const { tankMetrics } = await import('../renderer/utils/tankMetrics');
    const tank = buildTank({ tank_id: 71, all: {
      ...stats, radio_assisted_damage: 11049, track_assisted_damage: 6049,
      avg_damage_assisted_radio: 110.49, avg_damage_assisted_track: 60.49,
    } }, undefined);
    expect(tankMetrics(tank)).toMatchObject({ radio: 110, tracking: 60, avgAssist: 171 });
    const zero = buildTank({ tank_id: 71, all: {
      ...stats, radio_assisted_damage: 0, track_assisted_damage: 0, avg_damage_assisted: 100,
    } }, undefined);
    expect(zero.avgAssist).toBe(0);
    expect(zero.wnx).toBe(zero.wn8);
  });

  it('retries XVM once on explicit sync and records partial coverage on the profile and chart', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (url.includes('/wn8exp.json') && !calls++) return new Response(null, { status: 404 });
      return fixtures(url);
    });
    expect(await call('player:info')).toMatchObject({ wn8RatedBattles: 0, xvmStale: true });
    const [player] = await Promise.all([call('player:info', true), call('tanks:list', true)]);
    expect(calls).toBe(2);
    expect(cache.getWgDataCache(1, 'NA')).toBeNull();
    expect(cache.getProgressSnapshots(1, 'NA')).toEqual([]);
    const snapshots = await import('../main/services/repos/tank-snapshots-repo');
    expect(snapshots.getPreviousSnapshot(1, 71, Date.now() + 1, 'NA')).toBeNull();
    expect(snapshots.getPreviousSnapshot(1, 71, Date.now() + 1, 'EU')?.battles).toBe(100);
    expect(player).toMatchObject({ wn8RatedBattles: 100, xvmStale: false, statistics: { battles: 1000 } });
    expect(await call('progress:list')).toMatchObject([{ battles: 1000, wn8RatedBattles: 100 }]);
  });

  it('clears only downloaded statistics for the active owner and keeps advice and saved progress', async () => {
    const advice = { generatedAt: 123, summary: 'Watch', strengths: [], weaknesses: [], tips: ['Check cover'] };
    const other = { ...owner, accountId: 2 };
    cache.saveTankDetails(71, { recommendations: advice }, owner);
    cache.saveTankDetails(71, { rawStats: stats }, other);
    await call('player:info');
    expect(await call('tanks:details', 71)).toMatchObject({ recommendations: advice, rawStats: stats });
    await call('cache:clear');
    expect(cache.getTankDetails(71, owner)?.data).toEqual({ recommendations: advice });
    expect(await call('tanks:saved-tips', 71)).toEqual(advice);
    expect(cache.getTankDetails(71, other)?.data).toEqual({ rawStats: stats });
    expect(cache.getPlayerInfo()).toBeNull();
    expect(cache.getWgDataCache(1)).toBeNull();
    expect(await call('progress:list')).toHaveLength(1);
    vi.stubGlobal('fetch', () => new Response(null, { status: 403 }));
    await expect(call('tanks:details', 71)).rejects.toThrow('HTTP 403');
  });

  it('ignores late results from both consumers of a shared request after clearing', async () => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('/tanks/stats/')) await pending;
      return fixtures(url);
    });
    const both = Promise.allSettled([call('player:info'), call('tanks:details', 71)]);
    await call('cache:clear');
    release();
    expect((await both).map(result => result.status)).toEqual(['rejected', 'rejected']);
    expect(cache.getPlayerInfo()).toBeNull();
    expect(cache.getWgDataCache(1)).toBeNull();
    expect(cache.getTankDetails(71, owner)).toBeNull();
    expect(await call('progress:list')).toEqual([]);
  });

  it('paginates older archived weeks without returning another owner’s reports', async () => {
    const { getDb } = await import('../main/services/db');
    const write = getDb().prepare('INSERT INTO weekly_reports VALUES (?, ?, ?, ?)');
    for (let i = 0; i <= 105; i++)
      write.run(1, (2022 + Math.floor(i / 52)) + '-W' + String(1 + i % 52).padStart(2, '0'), '{}', i);
    write.run(2, '2026-W01', '{}', 200);
    expect(await call('coach:report-history', 10, 100)).toHaveLength(6);
    expect(await call('coach:report-history', 1, 105)).toEqual([{ isoWeek: '2022-W01', createdAt: 0 }]);
  });
});

it('explains unavailable WG profiles and recognizes Electron errors', async () => {
  vi.stubGlobal('fetch', () => response({ 1: null }));
  await expect(getPlayerInfo(1, '', 'EU')).rejects.toThrow(/account and region/);
  expect(friendlyWgError(new Error('TypeError: fetch failed'), 'Error')).toContain('Local reports');
  const wrapped = new Error("Error invoking remote method 'player:info': Error: INVALID_APPLICATION_ID");
  expect(friendlyWgError(wrapped, 'Error')).toContain('API key');
});

it('matches only available installers for this platform and architecture', () => {
  expect(matchesBuild('Hulldown-Setup.exe', 'linux', 'x64')).toBe(false);
  expect(matchesBuild('Hulldown-Setup.exe', 'win32', 'x64')).toBe(true);
  expect(matchesBuild('hulldown-linux-x64-1.12.2.zip', 'linux', 'x64')).toBe(true);
  expect(matchesBuild('hulldown-linux-x64-1.12.2.zip', 'linux', 'arm64')).toBe(false);
});

it('distinguishes actual announcements from similar words', async () => {
  const titles = ['Learn tank basics', 'Updated garage guide', 'Update 2.4.2 is here', 'Weekend missions'];
  vi.stubGlobal('fetch', () => new Response('<rss>' + titles.map((title, i) =>
    `<item><title>${title}</title><link>https://demo.invalid/${i}</link></item>`).join('') + '</rss>'));
  const all = await fetchNews('EU');
  expect(all.filter(item => item.isEvent).map(item => item.title)).toEqual(['Weekend missions']);
  expect(await fetchPatches('EU')).toMatchObject([{ title: titles[2], version: '2.4.2' }]);
});
