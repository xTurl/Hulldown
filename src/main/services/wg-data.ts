import { diag } from './diagnostics';
/**
 * WG data service: orchestrates fetching/caching of Wargaming API data
 * (tank stats + vehicle encyclopedia), XVM WN8 expected values, and the
 * derived WN8/WNX computations used across IPC handlers.
 *
 * Caching layers: in-memory (per app session, 1 h TTL) → SQLite (survives
 * restarts, 1 h TTL) → network. Concurrent cold-cache callers share a single
 * in-flight fetch.
 */
import * as wgService from './wargaming';
import * as cacheService from './cache';
import * as tankSnapshotsRepo from './repos/tank-snapshots-repo';
import { aggregateRatings, assistanceTotals, calculateWn8, validExpected } from '../../shared/utils/wn8';
import { calculateWnx } from '../../shared/utils/wnx';
import { artillery } from '../data/wnx.json';
import { wnxForTank, wnxUpdatedAt } from './wnx-data';
import { extractVehicleTag } from '../../shared/utils/vehicles';
import { HOUR, DAY } from '../../shared/utils/time';
import type { Tank, AppConfig } from '../../shared/types';
import { configuredKey as WG_API_KEY } from './wg-mode';
export { WG_API_KEY };

const WN8_EXP_TTL = DAY;

// In-memory cache for expensive WG API responses — cleared on app restart or manual cache clear
let memWgData: WgData | null = null;
let memEncyclopedia: Record<number, wgService.WgVehicle> | null = null;
// In-flight deduplication: concurrent callers share one fetch instead of hammering the WG API
let pendingWgData: Promise<WgData> | null = null;
let wgOwner: { accountId: number; region?: string } | undefined;
let generation = 0;

// WN8 expected values cache (XVM) — 24 h TTL, best-effort (null = unavailable)
let memWn8Exp: Map<number, wgService.Wn8ExpEntry> | null = null;
let memWn8ExpFetchedAt = 0;
let loadingExpected: Promise<void> | undefined;
let retryAfter = 0;

// name → tankId reverse lookup built from encyclopedia
let memNameToTankId: Map<string, number> | null = null;
// vehicle tag → tankId lookup (more reliable than name matching for replay enrichment)
let memTagToTankId: Map<string, number> | null = null;

export interface WgData {
  fetchedAt: number;
  tankStats: wgService.WgTankStat[];
  encyclopedia: Record<number, wgService.WgVehicle>;
}

// All consumers of a sync must discard its results after a reset, even
// when the vehicle request finished before the player or XVM request.
export function beginWgRead(accountId: number, region: string) {
  selectAccount(accountId, region);
  const started = generation;
  return () => {
    if (started !== generation) throw new Error('Public data changed. Please sync again.');
  };
}

export function clearMemCache(): void {
  generation++;
  memWgData = null;
  memEncyclopedia = null;
  memNameToTankId = null;
  memTagToTankId = null;
  pendingWgData = null;
}

function buildLookups(encyclopedia: Record<number, wgService.WgVehicle>): void {
  memEncyclopedia = encyclopedia;
  memNameToTankId = new Map();
  memTagToTankId = new Map();
  for (const vehicle of Object.values(encyclopedia)) {
    memNameToTankId.set(vehicle.name, vehicle.tank_id);
    memTagToTankId.set(vehicle.tag, vehicle.tank_id);
  }
}

function selectAccount(accountId: number, region?: string): void {
  if (wgOwner?.accountId !== accountId || wgOwner.region !== region) {
    clearMemCache();
    wgOwner = { accountId, region };
  }
}

/** Hydrate the dictionary locally without a network request or refreshing the stats TTL. */
export function restoreVehicleLookups(accountId: number, region?: string): void {
  selectAccount(accountId, region);
  if (memEncyclopedia) return;
  const saved = cacheService.getCachedEncyclopedia(accountId, region);
  if (saved) buildLookups(saved);
}

// A disk hit keeps its original timestamp. Only a fresh response updates SQLite's cache.
function rememberStats(config: AppConfig, data: WgData, persist = false) {
  const { accountId, region } = config;
  const { tankStats, encyclopedia, fetchedAt } = data;
  buildLookups(encyclopedia);
  memWgData = data;
  if (persist) cacheService.saveWgDataCache(accountId, tankStats, encyclopedia, region, fetchedAt);
  tankSnapshotsRepo.recordTankStatSnapshots(accountId, tankStats, fetchedAt, region);
  return data;
}

export async function getWgData(config: AppConfig, force = false): Promise<WgData> {
  selectAccount(config.accountId, config.region);
  const request = generation;
  if (!force && memWgData && Date.now() - memWgData.fetchedAt < HOUR) {
    diag('network','wg-memory','ok',{ageSec:Math.floor((Date.now()-memWgData.fetchedAt)/1000)});
    return memWgData;
  }

  if (!force && !memWgData) {
    const saved = cacheService.getWgDataCache(config.accountId, config.region);
    if (saved && Date.now() - saved.updatedAt < HOUR) {
      diag('network','wg-disk','ok',{ageSec:Math.floor((Date.now()-saved.updatedAt)/1000)});
      return rememberStats(config, {
        tankStats: saved.tankStats as WgData['tankStats'],
        encyclopedia: saved.encyclopedia as WgData['encyclopedia'],
        fetchedAt: saved.updatedAt,
      });
    }
  }

  // Return the in-flight promise if a fetch is already running — prevents duplicate WG API
  // requests when multiple IPC handlers call getWgData concurrently on a cold cache.
  if (pendingWgData) {
    diag('network','wg-shared-request','detail');
    return pendingWgData;
  }

  pendingWgData = (async () => {
    try {
      const tankStats = await wgService.getPlayerTankStats(config.accountId, WG_API_KEY, config.region);
      // Only fetch encyclopedia entries for tanks the player actually owns —
      // the full encyclopedia is ~1000 vehicles, the player typically has far fewer.
      const fetchedAt = Date.now();
      const tankIds = tankStats.map(t => t.tank_id);
      const encyclopedia = await wgService.getVehicleEncyclopedia(WG_API_KEY, config.region, tankIds);
      const data = { tankStats, encyclopedia, fetchedAt };
      if (request !== generation) return data;
      return rememberStats(config, data, true);
    } finally {
      if (request === generation) pendingWgData = null;
    }
  })();

  return pendingWgData;
}

/** Warm the local XVM table even when stale. No request or TTL extension. */
export function getExpectedStatus(): number | null {
  if (!memWn8Exp && !loadingExpected) {
    const cached = cacheService.getExpectedValues();
    if (cached) {
      memWn8Exp = cached.values;
      memWn8ExpFetchedAt = cached.updatedAt;
    }
  }
  return memWn8Exp ? memWn8ExpFetchedAt : null;
}

export async function getWn8Exp(force = false): Promise<Map<number, wgService.Wn8ExpEntry> | null> {
  if (!force && Date.now() < retryAfter) {
    diag('network','xvm-cooldown','skip',{cached:!!memWn8Exp});
    return memWn8Exp;
  }
  getExpectedStatus();
  if (memWn8Exp && Date.now() - memWn8ExpFetchedAt < WN8_EXP_TTL) {
    diag('network','xvm-cache','detail',{ageSec:Math.floor((Date.now()-memWn8ExpFetchedAt)/1000)});
    return memWn8Exp;
  }
  loadingExpected ??= wgService.getWn8ExpectedValues().then(values => {
    for (const [id, row] of values) {
      if (!Number.isSafeInteger(id) || id <= 0 || !validExpected(row)) values.delete(id);
    }
    if (!values.size) throw new Error('Empty XVM table');
    retryAfter = 0;
    memWn8Exp = values;
    memWn8ExpFetchedAt = Date.now();
    cacheService.saveExpectedValues(values, memWn8ExpFetchedAt);
  }).catch((e) => {
    diag('network','xvm-fallback','warn',{cached:!!memWn8Exp,ageSec:memWn8Exp ? Math.floor((Date.now()-memWn8ExpFetchedAt)/1000) : undefined});
    retryAfter = Date.now() + 60_000;
    console.warn('[WN8] Expected values unavailable:', e instanceof Error ? e.message : e);
  }).finally(() => { loadingExpected = undefined; });
  await loadingExpected;
  return memWn8Exp;
}

export function expForTank(tankId: number): wgService.Wn8ExpEntry | undefined {
  const row = memWn8Exp?.get(tankId);
  return validExpected(row) ? row : undefined;
}

/**
 * Resolves a battle's tank to a WG tankId. Prefers tag-based lookup
 * (exact match to WG internal vehicle tag) over name matching.
 */
export function resolveTankId(tankKey: string, tankName: string): number | undefined {
  return memTagToTankId?.get(extractVehicleTag(tankKey)) ?? memNameToTankId?.get(tankName);
}

export function getVehicle(tankId: number | undefined): wgService.WgVehicle | undefined {
  return tankId !== undefined ? memEncyclopedia?.[tankId] : undefined;
}

const spgs = new Set(artillery);
export function needsStun(id: number) {
  return spgs.has(id) || getVehicle(id)?.type === 'SPG';
}

/** Returns the in-memory WG data if warm, without triggering a fetch. */
export function getMemWgData(): WgData | null {
  return memWgData;
}

// Prefer WG's unrounded totals. An absent assistance field is not a measured zero.
function wgRatingGroup({ tank_id, all }: wgService.WgTankStat) {
  const hasTotals = all.radio_assisted_damage != null && all.track_assisted_damage != null;
  const hasAverages = all.avg_damage_assisted_radio != null && all.avg_damage_assisted_track != null;
  const hasStun = all.stun_assisted_damage != null || all.avg_damage_assisted_stun != null;
  const spg = needsStun(tank_id);
  const stun = spg ? all.stun_assisted_damage ?? (all.avg_damage_assisted_stun ?? 0) * all.battles : 0;
  const assist = hasTotals || hasAverages ? assistanceTotals(all).total + stun
    : all.avg_damage_assisted != null ? all.avg_damage_assisted * all.battles : undefined;
  return {
    totals: {
      battles: all.battles, wins: all.wins, damage: all.damage_dealt, kills: all.frags, spotted: all.spotted,
      dropped: all.dropped_capture_points, assist: assist ?? 0,
    },
    expected: expForTank(tank_id),
    wnxExpected: assist == null || (spg && !hasStun) ? undefined : wnxForTank(tank_id),
  };
}

export function buildTank(t: wgService.WgTankStat, vehicle: wgService.WgVehicle | undefined): Tank {
  const stats = t.all;
  const battles = stats.battles;
  const assist = assistanceTotals(stats);
  const { totals, expected: exp, wnxExpected } = wgRatingGroup(t);
  return {
    tankId: t.tank_id,
    name: vehicle?.name || `Tank #${t.tank_id}`,
    tier: vehicle?.tier || 0,
    type: vehicle?.type || 'unknown',
    nation: vehicle?.nation || 'unknown',
    isPremium: vehicle?.is_premium || false,
    battles,
    wins: stats.wins,
    winRate: battles > 0 ? Math.round((stats.wins / battles) * 1000) / 10 : 0,
    wn8: calculateWn8(stats, exp),
    wnx: calculateWnx(totals, wnxExpected),
    wnxUpdatedAt: wnxUpdatedAt(), wnxFallback: wnxExpected?.fallback,
    hasExpectedValues: !!exp,
    avgDamage: battles > 0 ? Math.round(stats.damage_dealt / battles) : 0,
    avgDamageAssisted: battles ? Math.round(assist.radio / battles) : 0,
    avgDamageAssistedTrack: battles ? Math.round(assist.track / battles) : 0,
    avgAssist: battles ? Math.round(totals.assist / battles) : 0,
    avgDamageBlocked: Math.round(stats.avg_damage_blocked ?? 0),
    avgFrags: battles > 0 ? Math.round((stats.frags / battles) * 100) / 100 : 0,
    avgSpots: battles > 0 ? Math.round((stats.spotted / battles) * 100) / 100 : 0,
    survivalRate: battles > 0 ? Math.round((stats.survived_battles / battles) * 1000) / 10 : 0,
    avgXp: battles > 0 ? Math.round(stats.xp / battles) : 0,
  };
}

export function computeOverallWn8AndWnx(tankStats: wgService.WgTankStat[]) {
  return aggregateRatings(tankStats.map(wgRatingGroup));
}
