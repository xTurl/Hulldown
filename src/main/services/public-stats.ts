import { diag } from './diagnostics';
import type { AppConfig, PlayerInfo, TankDetails } from '../../shared/types';
import { DAY, HOUR } from '../../shared/utils/time';
import { parseSavedAdvice } from '../coach/report-history';
import { getConfig } from './config';
import * as cacheService from './cache';
import * as wgService from './wargaming';
import { refreshWnx, wnxUpdatedAt } from './wnx-data';
import * as wgData from './wg-data';
import { cachedSetup } from './wg-vehicles';

// Public synchronization may download XVM. Offline coaching reads the saved table directly.
export async function prepareReplayRatings({ accountId, region }: AppConfig): Promise<void> {
  await wgData.getWn8Exp();
  const active = getConfig();
  if (active.accountId !== accountId || active.region !== region) throw new Error('The active player changed.');
  wgData.restoreVehicleLookups(accountId, region);
}

async function ratedTankData(config: AppConfig, force: boolean, freshVehicles = force) {
  const [data] = await Promise.all([wgData.getWgData(config, freshVehicles), wgData.getWn8Exp(force), refreshWnx(force)]);
  return data;
}

export async function readPlayerInfo(config: AppConfig, force: boolean) {
  const verify = wgData.beginWgRead(config.accountId, config.region);
  const cached = cacheService.getPlayerInfo();
  const player = cached?.data;
  if (!force && cached && player?.accountId === config.accountId && player.region === config.region && Date.now() - cached.updatedAt < HOUR) {
    diag('network','player-cache','ok',{ageSec:Math.floor((Date.now()-cached.updatedAt)/1000)});
    await Promise.all([prepareReplayRatings(config), refreshWnx()]);
    verify();
    if (player.wnxUpdatedAt === wnxUpdatedAt()) return player;
    // Do not reuse the former assisted rating after upgrading or changing the table.
    const saved = cacheService.getWgDataCache(config.accountId, config.region);
    const previous = saved ? wgData.computeOverallWn8AndWnx(saved.tankStats) : null;
    return { ...player, tankStatsPartial: saved?.partial, wnx: previous?.wnx ?? undefined, wnxRatedBattles: previous?.wnxRated ?? 0,
      wnxFallback: previous?.wnxFallback, wnxUpdatedAt: wnxUpdatedAt() };
  }

  // The account and vehicle endpoints advance independently. A fresh account
  // request must not be paired with the previous hour's vehicle cache.
  const [playerInfo, { tankStats, fetchedAt, partial }, wtr] = await Promise.all([
    wgService.getPlayerInfo(config.accountId, wgData.WG_API_KEY, config.region),
    ratedTankData(config, force, true),
    wgService.getPlayerWtr(config.accountId, wgData.WG_API_KEY, config.region).catch(() => undefined),
  ]);
  verify();
  const stats = playerInfo.statistics.all;
  const overall = wgData.computeOverallWn8AndWnx(tankStats);
  const wn8 = overall.wn8;
  const result: PlayerInfo = {
    accountId: playerInfo.account_id,
    region: config.region,
    wtr, personalRating: playerInfo.global_rating,
    username: playerInfo.nickname,
    createdAt: playerInfo.created_at,
    lastBattle: playerInfo.last_battle_time,
    statistics: stats,
    tankStatsPartial: partial,
    wn8RatedBattles: overall.rated,
    wnxRatedBattles: overall.wnxRated, wnxFallback: overall.wnxFallback, wnxUpdatedAt: wnxUpdatedAt(),
    xvmStale: Date.now() - (wgData.getExpectedStatus() ?? 0) >= DAY,
    wn8: wn8 ?? undefined, wnx: overall.wnx ?? undefined,
  };
  const mismatch = overall.rated > stats.battles || overall.wnxRated > stats.battles;
  diag('data', 'career-coverage', mismatch || partial ? 'warn' : 'ok', {
    total: stats.battles, rated: overall.rated, wnxRated: overall.wnxRated, fallback: overall.wnxFallback,
    ageSec: Math.floor((Date.now() - fetchedAt) / 1000), partial,
  });
  if (partial) return result;
  // Keep the measurements visible, but do not freeze a contradictory pair
  // into the hour cache or history. The next sync can repair it.
  if (mismatch) {
    cacheService.clearPlayerInfoCache();
    return result;
  }
  cacheService.savePlayerInfo(result);

  const last = cacheService.getLastProgressSnapshot(config.accountId, config.region);
  if (wn8 !== null && (!last || stats.battles > last.battles ||
      (stats.battles === last.battles && ((last.wnx == null && overall.wnx != null) ||
        (last.wn8RatedBattles ?? 0) > last.battles || (last.wnxRatedBattles ?? 0) > last.battles)))) {
    cacheService.saveProgressSnapshot({
      accountId: config.accountId,
      region: config.region,
      takenAt: Date.now(),
      battles: stats.battles,
      wn8RatedBattles: overall.rated,
      wn8,
      wnx: overall.wnx, wnxRatedBattles: overall.wnxRated,
      winRate: stats.battles > 0 ? Math.round((stats.wins / stats.battles) * 1000) / 10 : 0,
      rawWins: stats.wins,
      rawDamage: stats.damage_dealt,
      rawFrags: stats.frags,
      rawSurvived: stats.survived_battles,
      rawXp: stats.xp,
      rawSpotted: stats.spotted,
      rawDroppedCp: stats.dropped_capture_points,
    });
  }

  return result;
}

export async function readTankList(config: AppConfig, force: boolean) {
  const verify = wgData.beginWgRead(config.accountId, config.region);
  const { tankStats, encyclopedia } = await ratedTankData(config, force);
  verify();
  return tankStats
    .filter(t => t.all.battles > 0)
    .map(t => wgData.buildTank(t, encyclopedia[t.tank_id]))
    .sort((a, b) => b.battles - a.battles);
}

function isValidTankDetails(d: Partial<TankDetails>, id: number): boolean {
  return (
    d.tankId === id &&
    [d.name, d.nation, d.type].every(value => typeof value === 'string' && value.trim()) &&
    [d.tier, d.battles, d.wins, d.winRate, d.wn8, d.avgDamage, d.survivalRate,
      d.avgFrags, d.avgSpots, d.avgXp].every(Number.isFinite) &&
    [d.avgDamageAssisted, d.avgDamageAssistedTrack, d.avgDamageBlocked].every(v => v === null || Number.isFinite(v)) &&
    [d.wnx, d.avgAssist].every(v => v == null || Number.isFinite(v))
  );
}

export async function readTankDetails(config: AppConfig, id: number, force: boolean) {
  const verify = wgData.beginWgRead(config.accountId, config.region);
  const cached = cacheService.getTankDetails(id, config);
  // Advice can outlive the statistics schema. Check its shape independently
  // so refreshing old stats cannot discard a valid, account-owned record.
  const saved = cached?.data as Partial<TankDetails> | undefined;
  const recommendations = parseSavedAdvice(saved?.recommendations);
  let data: wgData.WgData;
  let tankStat: wgService.WgTankStat | undefined;
  try {
    data = await ratedTankData(config, force);
    tankStat = data.tankStats.find(t => t.tank_id === id);
    if (!tankStat && data.partial) throw new Error('Invalid vehicle statistics');
  } catch (error) {
    verify();
    if (!force && saved && isValidTankDetails(saved, id)) {
      diag('network','tank-fallback','warn',{ageSec:Math.floor((Date.now()-(cached?.updatedAt??0))/1000)});
      return { ...saved, setup: cachedSetup.parse(saved.setup),
        wnx: saved.wnxUpdatedAt === wnxUpdatedAt() ? saved.wnx : null, recommendations, stale: true, updatedAt: saved.updatedAt ?? cached?.updatedAt };
    }
    throw error;
  }
  verify();
  if (!tankStat) throw new Error(`Tank ${id} not found`);

  const details: TankDetails = {
    ...wgData.buildTank(tankStat, data.encyclopedia[id]),
    setup: data.encyclopedia[id]?.setup,
    mapStats: [],
    updatedAt: data.fetchedAt,
    recommendations,
    rawStats: Object.fromEntries(Object.entries(tankStat.all).filter((entry): entry is [string, number] => entry[1] != null)),
  };

  cacheService.saveTankDetails(id, details, config);
  return details;
}
