import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { friendlyWgError } from '../shared/utils/wgErrors';
import { fetchNews } from '../main/services/news';
import { fetchPatches } from '../main/services/patches';
import { matchesBuild } from '../main/services/updater';
import { getPlayerInfo } from '../main/services/wargaming';
import type { TankDetails } from '../shared/types';
import { equipmentTypes, perkIds } from '../shared/types/tank-setup';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
const iconFetch = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock('electron', () => ({
  app: { getPath: () => ':memory:', isPackaged: false },
  ipcMain: { handle: handlers.set.bind(handlers) },
  net: { fetch: iconFetch },
}));
vi.mock('../main/services/config', () => ({ getConfig: () => ({ ...owner }) }));
vi.mock('better-sqlite3', () => import('./sqlite'));

const owner = { accountId: 1, region: 'EU' };
const stats = { radio_assisted_damage: 0, track_assisted_damage: 0, battles: 100, wins: 50, losses: 50, draws: 0, survived_battles: 30, damage_dealt: 150000,
  frags: 100, spotted: 100, dropped_capture_points: 50, xp: 50000 };
const call = (name: string, ...args: unknown[]) => handlers.get(name)!(null, ...args);
const response = (data: unknown) => Response.json({ status: 'ok', data });
const fixtures = (url: string) => {
  if (url.includes('/account/wtr/')) return response({ 1: { account_id: 1, rating: 8235 } });
  if (url.includes('/account/info/'))
    return response({ 1: { account_id: 1, nickname: 'One', global_rating: 6123, statistics: { all: { ...stats, battles: 1000 } } } });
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
    vi.stubEnv('WG_API_KEY','test-application');
    vi.resetModules();
    cache = await import('../main/services/cache');
    const { registerHandlers } = await import('../main/ipc/handlers');
    registerHandlers(() => true);
    vi.stubGlobal('fetch', fixtures);
  });
  afterEach(() => cache.closeDb());

  it('caches separate account ratings and isolates the optional WTR request by player and region', async () => {
    const fetch = vi.fn(fixtures);
    vi.stubGlobal('fetch', fetch);
    const ratings = { region: 'EU', wtr: 8235, personalRating: 6123 };
    expect(await call('player:info')).toMatchObject(ratings);
    expect(cache.getPlayerInfo()?.data).toMatchObject(ratings);
    expect(await call('player:info')).toMatchObject(ratings);
    const calls = () => fetch.mock.calls.filter(([url]) => url.includes('/account/wtr/'));
    expect(calls()).toHaveLength(1);
    const url = new URL(calls()[0][0]);
    expect(url.host).toBe('api.worldoftanks.eu');
    expect(url.searchParams.get('account_id')).toBe('1');
    cache.savePlayerInfo({ ...cache.getPlayerInfo()!.data, region: 'NA', wtr: 9999 });
    expect(await call('player:info')).toMatchObject(ratings);
    expect(calls()).toHaveLength(2);
  });

  it('keeps the player profile when either rating is missing, malformed or unavailable', async () => {
    for (const data of [{ 1: { account_id: 2, rating: 9999 } }, { 1: { account_id: 1, rating: -1 } },
      { 1: null }, { 2: { account_id: 2, rating: 8000 } }, null]) {
      vi.stubGlobal('fetch', (url: string) => {
        if (!url.includes('/account/wtr/')) return fixtures(url);
        if (!data) throw new Error('Offline');
        return response(data);
      });
      const profile = await call('player:info', true);
      expect(profile).toMatchObject({ personalRating: 6123, statistics: { battles: 1000 } });
      expect(cache.getPlayerInfo()?.data.wtr).toBeUndefined();
    }
    vi.stubGlobal('fetch', (url: string) => url.includes('/account/info/') ?
      response({ 1: { account_id: 1, nickname: 'One', global_rating: null, statistics: { all: stats } } }) : fixtures(url));
    expect(await call('player:info', true)).toMatchObject({ wtr: 8235, personalRating: undefined });
  });

  it('takes no path or URL for field icons and works without a configured installation', async () => {
    await expect(call('tanks:field-icons', '/tmp/other')).rejects.toThrow();
    await expect(call('tanks:field-icons', 'https://example.com')).rejects.toThrow();
    await expect(call('tanks:field-icons')).resolves.toEqual({});
    await expect(call('battle:icons', 'france-EBR')).resolves.toEqual({});
    await expect(call('battle:icons', '../france-EBR')).rejects.toThrow();
    await expect(call('battle:icons', 'france-EBR', 'extra')).rejects.toThrow();
    await expect(call('tanks:thumbnails', ['france-EBR'])).resolves.toEqual({});
    await expect(call('tanks:presentation')).resolves.toEqual({ vehicles: [], flags: {}, mastery: {} });
    await expect(call('tanks:presentation', '/tmp/other')).rejects.toThrow();
    for (const keys of [[], ['../france-EBR'], ['https://example.com'], ['france-EBR', 1], Array(51).fill('france-EBR')])
      await expect(call('tanks:thumbnails', keys)).rejects.toThrow();
    await expect(call('tanks:thumbnails', ['france-EBR'], 'extra')).rejects.toThrow();
  });

  it('uses the game offline, fetches only missing icons and prefers local images over cached WG images', async () => {
    const game = await import('../main/services/game-icons');
    const local = Object.fromEntries([...equipmentTypes, ...Object.keys(perkIds), 'driver'].map(key => [key, 'local']));
    vi.spyOn(game, 'localSetupIcons').mockReturnValue(local);
    iconFetch.mockReset();
    await expect(call('tanks:setup-icons')).resolves.toEqual(local);
    expect(iconFetch).not.toHaveBeenCalled();

    delete local.Repairs;
    const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    iconFetch.mockResolvedValueOnce(new Response(bytes, { headers: { 'content-type': 'image/png' } }));
    await expect(call('tanks:setup-icons')).resolves.toEqual({ ...local, Repairs: 'data:image/png;base64,' + bytes.toString('base64') });
    expect(iconFetch).toHaveBeenCalledTimes(1);
    expect(iconFetch.mock.calls[0][0]).toMatch(/\/tankmen\/skills\/big\/repair\.png$/);
    local.Repairs = 'restored';
    await expect(call('tanks:setup-icons')).resolves.toEqual(local);
    expect(iconFetch).toHaveBeenCalledTimes(1);
  });

  it('only serves fixed public WG icons and shares one download between guides', async () => {
    const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const png = (data: Uint8Array<ArrayBuffer>) => new Response(data, { headers: { 'content-type': 'image/png' } });
    iconFetch.mockReset().mockImplementation(async url => {
      if (String(url).endsWith('/turbocharger.png')) throw new Error('Offline');
      if (String(url).endsWith('/improvedSights.png')) return new Response('Error page');
      if (String(url).endsWith('/rammer.png')) return png(new Uint8Array(64));
      if (String(url).endsWith('/coatedOptics.png')) return png(new Uint8Array(33000));
      return png(Uint8Array.from(Buffer.from(pixel, 'base64')));
    });
    await expect(call('tanks:setup-icons', 'https://example.com')).rejects.toThrow();
    expect(iconFetch).not.toHaveBeenCalled();
    const [icons, other] = await Promise.all([call('tanks:setup-icons'), call('tanks:setup-icons')]);
    expect(icons).toEqual(other);
    expect(icons).toEqual(await call('tanks:setup-icons'));
    expect(icons).toMatchObject({ Repairs: 'data:image/png;base64,' + pixel, hardening: 'data:image/png;base64,' + pixel });
    for (const key of ['turbo', 'aiming', 'rammer', 'optics']) expect(icons).not.toHaveProperty(key);
    const total = equipmentTypes.length + Object.keys(perkIds).length;
    expect(Object.keys(icons as object)).toHaveLength(total - 4);
    expect(iconFetch).toHaveBeenCalledTimes(total);
    expect(new Set(iconFetch.mock.calls.map(([url]) => url)).size).toBe(total);
    for (const [url, options] of iconFetch.mock.calls) {
      expect(url).toMatch(/^https:\/\/api\.worldoftanks\.eu\/static\/[\d.]+\/wot\/encyclopedia\/(artefact|tankmen\/skills\/big)\/\w+\.png$/);
      expect(options).toMatchObject({ redirect: 'error', credentials: 'omit' });
    }
  });

  it('carries vehicle compatibility through public sync, disk reads and offline tank details', async () => {
    let queries = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!url.includes('/encyclopedia/vehicles/')) return fixtures(url);
      queries++;
      const fields = new URL(url).searchParams.get('fields')!.split(',');
      expect(fields).toEqual(expect.arrayContaining(['crew', 'provisions']));
      return response({ 71: { tank_id: 71, name: 'Example', tag: 'Example', type: 'heavyTank', tier: 8, nation: 'poland',
        crew: [{ member_id: 'commander', roles: { commander: 'Commander', radioman: 'Radio Operator' } }],
        provisions: [24057, 21241, 25593, 3835] } });
    });
    const setup = { crew: [['commander', 'radioman']], equipment: ['hardening', 'rammer', 'turbo'] };
    expect(await call('tanks:list')).toMatchObject([{ imageKey: 'poland-Example' }]);
    expect(cache.getCachedEncyclopedia(1, 'EU')?.[71].setup).toEqual(setup);
    const { clearMemCache } = await import('../main/services/wg-data');
    clearMemCache();
    expect(await call('tanks:details', 71)).toMatchObject({ setup });
    expect(queries).toBe(1);
    await call('cache:clearMem');
    vi.stubGlobal('fetch', () => { throw new Error('Offline'); });
    expect(await call('tanks:details', 71)).toMatchObject({ setup, stale: true });
  });

  it('only returns identifiable players from a mixed search response', async () => {
    vi.stubGlobal('fetch', () => response([null, { account_id: 1, nickname: null },
      { account_id: null, nickname: 'One' }, { account_id: 2, nickname: '  ' }, { account_id: 3, nickname: 'Three' }]));
    expect(await call('player:search', 'Thr', 'EU')).toEqual([{ account_id: 3, nickname: 'Three' }]);
    vi.stubGlobal('fetch', () => response({ 1: null }));
    await expect(call('player:search', 'Thr', 'EU')).rejects.toThrow(/Invalid/);
  });

  it('keeps the previous profile and progress when WG omits a required field', async () => {
    await call('player:info');
    const saved = cache.getPlayerInfo();
    const base = { account_id: 1, nickname: 'One', statistics: { all: { ...stats, battles: 1100 } } };
    for (const player of [{ ...base, nickname: null }, { ...base, statistics: null },
      { ...base, statistics: { all: null } }, { ...base, statistics: { all: { ...base.statistics.all, xp: null } } }]) {
      vi.stubGlobal('fetch', (url: string) => url.includes('/account/info/') ? response({ 1: player }) : fixtures(url));
      await expect(call('player:info', true)).rejects.toThrow(/profile|statistics/i);
      expect(cache.getPlayerInfo()).toEqual(saved);
      expect(await call('progress:list')).toMatchObject([{ battles: 1000 }]);
    }
  });

  it('shows only usable tank rows, skips incomplete career snapshots and retries on the next read', async () => {
    const ids: (string | null)[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      if (url.includes('/tanks/stats/')) return response({ 1: [
        null, { tank_id: null, all: stats }, { tank_id: 2, all: null },
        { tank_id: 3, all: { ...stats, damage_dealt: null } },
        { tank_id: 71, all: { ...stats, radio_assisted_damage: null, avg_damage_blocked: null } },
      ] });
      if (url.includes('/encyclopedia/vehicles/')) ids.push(new URL(url).searchParams.get('tank_id'));
      return fixtures(url);
    });
    const [player, list] = await Promise.all([call('player:info'), call('tanks:list')]);
    expect(ids).toEqual(['71']);
    expect(player).toMatchObject({ tankStatsPartial: true, wn8RatedBattles: 100, wnxRatedBattles: 0 });
    expect(list).toMatchObject([{ tankId: 71, battles: 100, avgDamage: 1500, avgDamageBlocked: null,
      avgAssist: null, avgDamageAssisted: null, avgDamageAssistedTrack: 0 }]);
    expect(cache.getWgDataCache(1, 'EU')).toBeNull();
    expect(cache.getPlayerInfo()).toBeNull();
    expect(await call('progress:list')).toEqual([]);
    vi.stubGlobal('fetch', fixtures);
    await call('player:info');
    expect(await call('progress:list')).toMatchObject([{ battles: 1000, wn8RatedBattles: 100 }]);
  });

  it('distinguishes an empty garage from missing, unusable or foreign tank statistics', async () => {
    await call('tanks:list');
    const saved = cache.getWgDataCache(1, 'EU');
    const vehicles = vi.fn();
    for (const data of [{}, { 1: null }, { 1: [null] }, { 1: [{ tank_id: 71, all: { ...stats, battles: null } }] },
      { 1: [{ tank_id: 71, all: stats }, { account_id: 2, tank_id: 72, all: stats }] }]) {
      vi.stubGlobal('fetch', (url: string) => url.includes('/tanks/stats/') ? response(data) : fixtures(url));
      await expect(call('tanks:list', true)).rejects.toThrow('Invalid vehicle statistics');
      expect(cache.getWgDataCache(1, 'EU')).toEqual(saved);
    }
    vi.stubGlobal('fetch', (url: string) => {
      if (url.includes('/tanks/stats/')) return response({ 1: [] });
      if (url.includes('/encyclopedia/vehicles/')) vehicles();
      return fixtures(url);
    });
    expect(await call('tanks:list', true)).toEqual([]);
    expect(vehicles).not.toHaveBeenCalled();
  });

  it('rejects unusable cached profiles and ignores null cached tanks on both read paths', async () => {
    cache.savePlayerInfo({ accountId: 1, username: 'One', statistics: null });
    const player = await call('player:info');
    expect(player).toMatchObject({ statistics: { battles: 1000 } });
    await call('cache:clearMem');
    cache.saveWgDataCache(1, [null, { tank_id: 71, all: stats }, { tank_id: 3, all: null }], {}, 'EU');
    cache.savePlayerInfo({ ...player as object, wnxUpdatedAt: 0 });
    expect(await call('player:info')).toMatchObject({ statistics: { battles: 1000 }, tankStatsPartial: true });
    expect(await call('tanks:list')).toMatchObject([{ tankId: 71, battles: 100 }]);
  });

  it('distinguishes missing assistance from zero in ratings, comparisons and recovery', async () => {
    const { getPreviousSnapshot } = await import('../main/services/repos/tank-snapshots-repo');
    const { formatMetric, tankMetrics } = await import('../renderer/utils/tankMetrics');
    vi.stubGlobal('fetch', (url: string) => url.includes('/tanks/stats/') ? response({ 1: [
      { tank_id: 1, all: { ...stats, radio_assisted_damage: null, avg_damage_blocked: null } },
      { account_id: null, tank_id: 33, all: { ...stats, avg_damage_blocked: 0 } },
      { tank_id: 49, all: { ...stats, radio_assisted_damage: null, track_assisted_damage: null, avg_damage_assisted: 125 } },
      { tank_id: 273, all: { ...stats, stun_assisted_damage: null } },
      { tank_id: 833, all: { ...stats, stun_assisted_damage: 0 } },
    ] }) : fixtures(url));
    const player = await call('player:info');
    expect(player).toMatchObject({ wnxRatedBattles: 300 });
    const details = await call('tanks:details', 1) as TankDetails;
    expect(details.rawStats).not.toHaveProperty('radio_assisted_damage');
    expect(tankMetrics(details)).toMatchObject({ avgAssist: null, radio: null, tracking: 0, avgBlocked: null, wnx: null });
    expect(formatMetric('avgAssist', tankMetrics(details).avgAssist)).toBe('—');
    expect(await call('tanks:details', 33)).toMatchObject({ avgAssist: 0, avgDamageBlocked: 0, wnx: expect.any(Number) });
    expect(await call('tanks:details', 49)).toMatchObject({ avgAssist: 125, avgDamageAssisted: null, avgDamageAssistedTrack: null });
    expect(await call('tanks:details', 273)).toMatchObject({ avgAssist: null, wnx: null });
    expect(await call('tanks:details', 833)).toMatchObject({ avgAssist: 0, wnx: expect.any(Number) });
    expect(getPreviousSnapshot(1, 1, Date.now() + 1, 'EU')).toBeNull();
    expect(getPreviousSnapshot(1, 33, Date.now() + 1, 'EU')?.assistedDamage).toBe(0);
  });

  it('keeps WN8 coverage when the accompanying XVM table has a null entry', async () => {
    vi.stubGlobal('fetch', (url: string) => url.includes('/wn8exp.json')
      ? response([null, { IDNum: 71, expDamage: 1500, expSpot: 1, expDef: .5, expFrag: 1, expWinRate: 50 }])
      : fixtures(url));
    expect(await call('player:info')).toMatchObject({ wn8RatedBattles: 100, xvmStale: false });
  });

  it('preserves a full garage and uses safe saved details when a partial refresh skips the selected tank', async () => {
    const saved = await call('tanks:details', 71);
    const garage = cache.getWgDataCache(1, 'EU');
    vi.stubGlobal('fetch', (url: string) => url.includes('/tanks/stats/')
      ? response({ 1: [null, { tank_id: 72, all: stats }] }) : fixtures(url));
    expect(await call('tanks:list', true)).toMatchObject([{ tankId: 72 }]);
    expect(cache.getWgDataCache(1, 'EU')).toEqual(garage);
    await call('cache:clearMem');
    expect(await call('tanks:details', 71)).toEqual({ ...saved as object, stale: true });
    cache.saveTankDetails(71, { ...saved as object, nation: null }, owner);
    await expect(call('tanks:details', 71)).rejects.toThrow('Invalid vehicle statistics');
  });

  it('keeps the profile and all tank stats when one of five encyclopedia batches contains a null entry', async () => {
    const { getVehicle, resolveTankId } = await import('../main/services/wg-data');
    const tanks = Array.from({ length: 401 }, (_, i) => ({ tank_id: i + 1, all: stats }));
    let batches = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (url.includes('/account/info/'))
        return response({ 1: { account_id: 1, nickname: 'One', statistics: { all: { ...stats, battles: 40100 } } } });
      if (url.includes('/tanks/stats/')) return response({ 1: tanks });
      if (url.includes('/encyclopedia/vehicles/')) {
        batches++;
        const ids = new URL(url).searchParams.get('tank_id')!.split(',').map(Number);
        return response(Object.fromEntries(ids.map(id => [id, id === 71 ? null :
          { tank_id: id, tag: 'Tag' + id, name: 'Vehicle ' + id }])));
      }
      return fixtures(url);
    });

    const [player, list] = await Promise.all([call('player:info', true), call('tanks:list', true)]);
    expect(batches).toBe(5);
    expect(player).toMatchObject({ accountId: 1, wn8RatedBattles: 100 });
    expect(list).toHaveLength(401);
    expect(list).toContainEqual(expect.objectContaining({ tankId: 71, name: 'Tank #71', battles: 100 }));
    expect(getVehicle(71)).toBeUndefined();
    expect(resolveTankId('test:Tag401', '')).toBe(401);
    expect(cache.getWgDataCache(1, 'EU')?.encyclopedia).not.toHaveProperty('71');
    expect(await call('tanks:details', 71)).toMatchObject({ name: 'Tank #71', avgDamage: 1500 });
    expect(batches).toBe(5);
  });

  it('filters invalid saved vehicle metadata consistently for offline replays and cached tank lists', async () => {
    const { getVehicle, resolveTankId, restoreVehicleLookups } = await import('../main/services/wg-data');
    cache.saveWgDataCache(1, [{ tank_id: 71, all: stats }], {
      70: null, 71: { tank_id: 72, tag: 'Other', name: 'Other' },
      73: { tank_id: 73, name: 'Missing tag' }, 74: { tank_id: 74, tag: 'Known', name: 'Known' },
    }, 'EU');
    restoreVehicleLookups(1, 'EU');
    expect(resolveTankId('test:Known', '')).toBe(74);
    expect(await call('tanks:list')).toMatchObject([{ tankId: 71, name: 'Tank #71' }]);
    expect(getVehicle(70)).toBeUndefined();
    expect(resolveTankId('test:Other', 'Missing tag')).toBeUndefined();
    expect(resolveTankId('test:Known', '')).toBe(74);
  });

  it('does not assign an already observed WG increment to a later replay', async () => {
    const config = { ...owner, username: 'One', replaysDir: '/replays', autoRefresh: true };
    const { getWgData } = await import('../main/services/wg-data');
    const { backfillAbandonedBattles } = await import('../main/services/abandoned-backfill');
    const { saveSnapshot, snapshotFromWgAll } = await import('../main/services/repos/tank-snapshots-repo');
    const { getDb } = await import('../main/services/db');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(2000);
    saveSnapshot(1, 71, snapshotFromWgAll(1000, { ...stats, battles: 99, losses: 49, damage_dealt: 149800 }), 'EU');
    await getWgData(config);
    getDb().prepare(`INSERT INTO battles
      (account_id, arena_id, played_at, tank_key, tank_name, map_name, battle_type, result, abandoned, bonus_type, region)
      VALUES (1, 'partial_latest', 3000, 'tank', 'Tank', 'Mines', 'Standard', 'incomplete', 1, 1, 'EU')`).run();
    clock.mockReturnValue(4000);
    expect((await backfillAbandonedBattles(config, [71])).resolved).toBe(0);
    expect(cache.getBattleByArenaId(1, 'partial_latest')?.result).toBe('incomplete');
    clock.mockReturnValue(5000);
    vi.stubGlobal('fetch', () => response({ 1: [null, { tank_id: 71, all: {
      ...stats, battles: 101, losses: 51, damage_dealt: 151361,
    } }] }));
    expect((await backfillAbandonedBattles(config, [71])).resolved).toBe(1);
    expect(cache.getBattleByArenaId(1, 'partial_latest')).toMatchObject({ result: 'loss', damage: 1361 });
  });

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
    expect(zero.wnx).toBeNull(); // no Tomato.gg reference for tank 71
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

  it('keeps an impossible pair out of history and retries with a fresh vehicle read', async () => {
    await call('player:info');
    let reads = 0;
    vi.stubGlobal('fetch', (url:string) => {
      if (url.includes('/tanks/stats/')) {
        reads++;
        return response({ 1: [{ tank_id: 71, all: { ...stats, battles: 9242 } }] });
      }
      if (url.includes('/account/info/'))
        return response({ 1: { account_id: 1, nickname: 'One', statistics: { all: { ...stats, battles: 9241 } } } });
      return fixtures(url);
    });
    expect(await call('player:info',true)).toMatchObject({ wn8RatedBattles:9242, statistics:{battles:9241} });
    expect(await call('progress:list')).toMatchObject([{battles:1000}]);
    expect(reads).toBe(1);
    expect(cache.getPlayerInfo()).toBeNull();
    await call('player:info');
    expect(reads).toBe(2);
    expect(cache.getPlayerInfo()).toBeNull();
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

  it('uses saved tank details on a failed background read but surfaces a forced refresh error', async () => {
    const saved = await call('tanks:details', 71);
    await call('cache:clearMem');
    vi.stubGlobal('fetch', () => new Response(null, { status: 403 }));
    expect(await call('tanks:details', 71)).toEqual({ ...saved as object, stale: true });
    await expect(call('tanks:details', 71, true)).rejects.toThrow('HTTP 403');
  });

  it('isolates cached vehicle lookups and in-memory statistics for the same ID in two regions', async () => {
    const { getWgData, resolveTankId, restoreVehicleLookups } = await import('../main/services/wg-data');
    cache.saveWgDataCache(1, [], { 42: { tank_id: 42, tag: 'Other', name: 'Other' } }, 'NA');
    restoreVehicleLookups(1);
    expect(resolveTankId('Other', 'Other')).toBe(42);
    restoreVehicleLookups(1, '');
    expect(resolveTankId('Other', 'Other')).toBeUndefined();
    await call('session:review', { period: 'last' });
    expect(resolveTankId('Other', 'Other')).toBeUndefined();
    const config = { ...owner, username: 'Player', replaysDir: '', autoRefresh: false };
    expect((await getWgData(config)).tankStats).toHaveLength(1);
    expect((await getWgData({ ...config, region: 'NA' })).tankStats).toHaveLength(1);
    expect(cache.getWgDataCache(1, 'NA')).not.toBeNull();
    expect(cache.getWgDataCache(1, 'EU')).toBeNull();
  });

  it('discards replay responses when the account number stays the same but the region changes', async () => {
    const pending = call('replays:list');
    owner.region = 'NA';
    try {
      await expect(pending).rejects.toThrow('The active player changed.');
    } finally {
      owner.region = 'EU';
    }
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
  await expect(getPlayerInfo(1, 'test', 'EU')).rejects.toThrow(/account and region/);
  expect(friendlyWgError(new Error('TypeError: fetch failed'), 'Error')).toContain('Local reports');
  const wrapped = new Error("Error invoking remote method 'player:info': Error: INVALID_APPLICATION_ID");
  expect(friendlyWgError(wrapped, 'Error')).toContain('API key');
  const invalid = new Error("Error invoking remote method 'player:info': Error: Invalid player statistics");
  expect(friendlyWgError(invalid, 'Error')).toContain('incomplete data');
});

it('retries null WG responses and reports a controlled error after the last attempt', async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(response(null)).mockResolvedValueOnce(response(null));
    vi.stubGlobal('fetch', fetch);
    const failure = expect(getPlayerInfo(1, 'test', 'EU')).rejects.toThrow('Invalid WG response');
    await vi.runAllTimersAsync();
    await failure;
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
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
    `<item><title>${title}</title><link>https://worldoftanks.eu/en/news/${i}</link></item>`).join('') + '</rss>'));
  const all = await fetchNews('EU');
  expect(all.filter(item => item.isEvent).map(item => item.title)).toEqual(['Weekend missions']);
  expect(await fetchPatches('EU')).toMatchObject([{ title: titles[2], version: '2.4.2' }]);
});
