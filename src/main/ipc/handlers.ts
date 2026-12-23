import { getWn8Lab } from '../services/wn8-lab';
import { getBattleByArenaId, getEvidence } from '../services/repos/battles-repo';
import { drillHistory, previewDrill, training } from '../services/drills';
import { app, ipcMain, shell, dialog } from 'electron';
import * as configService from '../services/config';
import * as cacheService from '../services/cache';
import * as wgService from '../services/wargaming';
import * as wgData from '../services/wg-data';
import * as newsService from '../services/news';
import * as patchesService from '../services/patches';
import * as replayParser from '../services/replay-parser';
import * as replayScan from '../services/replay-scan';
import { getSessionReview, getSessions, enrichBattle } from '../services/session-review';
import { getSessionReport } from '../services/session-report';
import { detectReplayDirectory } from '../services/wot-cache';
import * as updaterService from '../services/updater';
import { aggregateRatings } from '../../shared/utils/wn8';
import {
  assertString, assertNumber, assertOptionalNumber, assertConfig, assertBoolean, sessionQuerySchema,
  isValidTankDetails, labPeriodSchema, evidenceSchema, goalSchema, drillActionSchema, historyOffsetSchema,
} from './validators';
import type { TankDetails, WhatsNewInfo } from '../../shared/types';
import * as appState from '../services/app-state';
import { getReleaseNotesSince } from '../../shared/release-notes';
import { getHistoricalReport, getSavedBattleDebrief, parseSavedAdvice } from '../coach/report-history';
import { getLocalBattleDebrief, getLocalTankTips, getLocalWeeklyReport } from '../coach/local-coach';
import { DAY, HOUR } from '../../shared/utils/time';

const ONE_HOUR = HOUR;
const ALLOWED_PROTOCOLS = ['http:', 'https:', 'mailto:'];

/** Wraps an IPC handler so all errors are caught and logged before re-throwing. */
function handle(channel: string, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return await fn(...args);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`[IPC:${channel}]`, msg);
      throw e;
    }
  });
}

async function prepareReplayRatings(accountId: number): Promise<void> {
  await wgData.getWn8Exp();
  if (configService.getConfig().accountId !== accountId) throw new Error('The active player changed.');
  wgData.restoreVehicleLookups(accountId);
}

export function registerHandlers(): void {
  handle('config:get', () => configService.getRendererConfig());

  handle('config:save', (config) => {
    const prev = configService.getConfig();
    const validated = assertConfig(config);
    const removeKey = (config as Record<string, unknown>).removeClaudeApiKey === true;
    const recover = (config as Record<string, unknown>).recoverConfig === true;
    configService.saveConfig(validated, removeKey, recover);
    if (prev.accountId !== validated.accountId || prev.region !== validated.region) {
      wgData.clearMemCache();
      cacheService.clearPlayerInfoCache();
      // Vehicle lists already have owner IDs. Preserve the previous player's
      // offline lookups when switching accounts.
      if (prev.accountId === validated.accountId) cacheService.clearWgDataCache(validated.accountId);
    }
    if (prev.replaysDir !== validated.replaysDir || prev.region !== validated.region)
      replayScan.resetScanState(validated.accountId);
  });

  handle('player:search', (username, region) =>
    wgService.searchPlayer(assertString(username, 'username'), wgData.WG_API_KEY, assertString(region, 'region'))
  );

  handle('player:info', async forceRaw => {
    const force = forceRaw === undefined ? false : assertBoolean(forceRaw, 'force');
    const config = configService.getConfig();
    const verify = wgData.beginWgRead(config.accountId);
    const cached = cacheService.getPlayerInfo();
    const player = cached?.data as { accountId?: number; wnx?: number } | undefined;
    if (!force && cached && player?.accountId === config.accountId && player.wnx != null && Date.now() - cached.updatedAt < ONE_HOUR) {
      // Public sync owns the XVM refresh. Local reviews only read the saved table.
      await prepareReplayRatings(config.accountId);
      verify();
      return cached.data;
    }

    // Fetch all three data sources in parallel.
    const [playerInfo, { tankStats }, _wn8Exp] = await Promise.all([
      wgService.getPlayerInfo(config.accountId, wgData.WG_API_KEY, config.region),
      wgData.getWgData(config, force),
      wgData.getWn8Exp(force), // warms expected-values cache for accurate per-tank WN8 calculations
    ]);
    verify();
    const stats = playerInfo.statistics.all;
    const overall = wgData.computeOverallWn8AndWnx(tankStats);
    const wn8 = overall.wn8;
    const result = {
      accountId: playerInfo.account_id,
      username: playerInfo.nickname,
      createdAt: playerInfo.created_at,
      lastBattle: playerInfo.last_battle_time,
      statistics: stats,
      wn8RatedBattles: overall.rated,
      xvmStale: Date.now() - (wgData.getExpectedStatus() ?? 0) >= DAY,
      wn8: wn8 ?? undefined, wnx: overall.wnx ?? undefined,
    };
    cacheService.savePlayerInfo(result);

    const last = cacheService.getLastProgressSnapshot(config.accountId, config.region);
    if (wn8 !== null && overall.wnx !== null && (!last || stats.battles > last.battles)) {
      cacheService.saveProgressSnapshot({
        accountId: config.accountId,
        region: config.region,
        takenAt: Date.now(),
        battles: stats.battles,
        wn8RatedBattles: overall.rated,
        wn8,
        wnx: overall.wnx,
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
  });

  handle('tanks:list', async forceRaw => {
    const config = configService.getConfig();
    const force = forceRaw === undefined ? false : assertBoolean(forceRaw, 'force');
    const verify = wgData.beginWgRead(config.accountId);
    const [{ tankStats, encyclopedia }] = await Promise.all([
      wgData.getWgData(config, force),
      wgData.getWn8Exp(force),  // pre-warm expected values cache in parallel
    ]);

    verify();
    return tankStats
      .filter(t => t.all.battles > 0)
      .map(t => wgData.buildTank(t, encyclopedia[t.tank_id]))
      .sort((a, b) => b.battles - a.battles);
  });

  handle('tanks:details', async (tankId, forceRaw) => {
    const force = forceRaw === undefined ? false : assertBoolean(forceRaw, 'force');
    const id = assertNumber(tankId, 'tankId');
    const config = configService.getConfig();
    const verify = wgData.beginWgRead(config.accountId);
    const cached = cacheService.getTankDetails(id, config);
    // Advice can outlive the statistics schema. Check its shape independently
    // so refreshing old stats cannot discard a valid, account-owned record.
    const saved = cached?.data as Partial<TankDetails> | undefined;
    const recommendations = parseSavedAdvice(saved?.recommendations);
    let data: wgData.WgData;
    try {
      [data] = await Promise.all([wgData.getWgData(config, force), wgData.getWn8Exp(force)]);
    } catch (error) {
      verify();
      if (!force && saved && isValidTankDetails(saved)) {
        return { ...saved, recommendations, stale: true, updatedAt: saved.updatedAt ?? cached?.updatedAt };
      }
      throw error;
    }
    verify();
    const { tankStats, encyclopedia } = data;
    const tankStat = tankStats.find(t => t.tank_id === id);
    if (!tankStat) throw new Error(`Tank ${id} not found`);

    const details: TankDetails = {
      ...wgData.buildTank(tankStat, encyclopedia[id]),
      mapStats: [],
      updatedAt: data.fetchedAt,
      recommendations,
      rawStats: { ...tankStat.all } as Record<string, number>,
    };

    cacheService.saveTankDetails(id, details, config);
    return details;
  });

  handle('tanks:saved-tips', tankId => {
    const owner = configService.getConfig();
    const saved = cacheService.getTankDetails(assertNumber(tankId, 'tankId'), owner)?.data as Partial<TankDetails> | undefined;
    return parseSavedAdvice(saved?.recommendations);
  });
  handle('tanks:local-tips', tankId => {
    const { accountId, region } = configService.getConfig();
    return getLocalTankTips(accountId, assertNumber(tankId, 'tankId'), region);
  });
  handle('battle:local-debrief', arenaId => {
    const { accountId, region } = configService.getConfig();
    return getLocalBattleDebrief(accountId, assertString(arenaId, 'arenaId'), region);
  });
  handle('battle:saved-debrief', arenaId =>
    getSavedBattleDebrief(configService.getConfig().accountId, assertString(arenaId, 'arenaId'))
  );
  handle('coach:local-report', () => {
    const { accountId, region } = configService.getConfig();
    return getLocalWeeklyReport(accountId, new Date(), region);
  });
  handle('coach:historical-report', isoWeek =>
    getHistoricalReport(configService.getConfig().accountId, assertString(isoWeek, 'isoWeek'))
  );

  handle('coach:report-history', (limitRaw, offsetRaw) => {
    const config = configService.getConfig();
    const limitRequested = assertOptionalNumber(limitRaw, 'limit', 10);
    const limit = Math.max(1, Math.min(Math.floor(limitRequested), 100));
    return cacheService.listWeeklyReports(config.accountId, limit, historyOffsetSchema.parse(offsetRaw ?? 0));
  });

  handle('cache:clearMem', () => {
    wgData.clearMemCache();
    cacheService.clearWgDataCache(configService.getConfig().accountId);
  });

  handle('cache:clearPlayerInfo', () => {
    wgData.clearMemCache();
    cacheService.clearPlayerInfoCache();
  });

  // Only refetchable WG data. Saved advice and old reports may be irreplaceable.
  handle('cache:clear', () => {
    wgData.clearMemCache();
    cacheService.clearDownloadedStats(configService.getConfig());
  });

  handle('cache:stats', () => {
    const { accountId, region } = configService.getConfig();
    return cacheService.getStats(accountId, region);
  });

  handle('progress:list', () => {
    const config = configService.getConfig();
    return cacheService.getProgressSnapshots(config.accountId, config.region);
  });

  handle('news:fetch', () => {
    const config = configService.getConfig();
    return newsService.fetchNews(config.region);
  });

  handle('patches:fetch', () => {
    const config = configService.getConfig();
    return patchesService.fetchPatches(config.region);
  });

  handle('replays:detect-folder', () => detectReplayDirectory());

  function localPlayer(owner?: unknown) {
    const config = configService.getConfig();
    if (!config.accountId || (owner !== undefined && owner !== `${config.region}:${config.accountId}`))
      throw new Error('The active player changed.');
    wgData.restoreVehicleLookups(config.accountId);
    wgData.getExpectedStatus();
    return config;
  }
  handle('coach:wn8-lab', raw => {
    const { accountId, region } = localPlayer();
    return getWn8Lab(accountId, labPeriodSchema.parse(raw), new Date(), region);
  });
  handle('coach:evidence', raw => {
    const selection = evidenceSchema.parse(raw);
    const { accountId, region } = localPlayer();
    const rows = typeof selection === 'string'
      ? [getBattleByArenaId(accountId, selection, region)].filter(b => b !== null)
      : getEvidence(accountId, selection, region);
    return rows.map(enrichBattle);
  });
  handle('training:preview', raw => previewDrill(localPlayer(), goalSchema.parse(raw)));
  handle('training:current', (owner, raw) =>
    training(localPlayer(assertString(owner, 'player')), drillActionSchema.parse(raw)));
  handle('training:history', offset => drillHistory(localPlayer(), historyOffsetSchema.parse(offset)));

  handle('session:review', raw => {
    const query = sessionQuerySchema.parse(raw);
    const { accountId, region } = localPlayer();
    return getSessionReview(accountId, query, new Date(), region);
  });

  handle('session:today', async (daysRaw, tankRaw) => {
    const config = configService.getConfig();
    const days = assertOptionalNumber(daysRaw, 'days', 1);
    if (![1, 3, 7, 30].includes(days)) throw new Error('Unsupported session range');
    const tank = tankRaw ? assertString(tankRaw, 'tankKey') : undefined;
    await prepareReplayRatings(config.accountId);
    return getSessionReport(config.accountId, days, tank, new Date(), config.region);
  });

  handle('replays:inspect-folder', folder => replayParser.inspectReplayFolder(assertString(folder, 'folder')));

  handle('player:detect', async (folder) => {
    const dir = folder === undefined ? configService.getConfig().replaysDir : assertString(folder, 'folder');
    if (!dir) return null;
    const info = await replayParser.inspectReplayFolder(dir).catch(() => null);
    return info?.players.length === 1 ? info.players[0] : null;
  });

  handle('player:detect-all', () => {
    const config = configService.getConfig();
    if (!config.replaysDir) return [];
    return replayParser.detectAllPlayersFromReplays(config.replaysDir);
  });

  handle('replays:tank-maps', (tankName, tankKey, sinceMs) => {
    const config = configService.getConfig();
    const ctx = cacheService.getReplayTankContext(config.accountId, assertString(tankName, 'tankName'),
      sinceMs === undefined ? undefined : assertNumber(sinceMs, 'sinceMs'), tankKey == null ? undefined : assertString(tankKey, 'tankKey'), config.region);
    return ctx?.mapStats ?? [];
  });

  handle('replays:scan', full => {
    const config = configService.getConfig();
    return replayScan.scanReplayDirectory(config, full === undefined ? false : assertBoolean(full, 'full'));
  });

  handle('replays:list', async (limit, offset) => {
    const config = configService.getConfig();
    const battles = cacheService.getBattles(
      config.accountId,
      assertOptionalNumber(limit, 'limit', 10),
      assertOptionalNumber(offset, 'offset', 0), config.region,
    );
    // Recent replay blocks carry their own compact tank ID. Keep the local
    // battle list available even if the WG encyclopedia cannot be reached.
    await prepareReplayRatings(config.accountId);

    return battles.map(enrichBattle);
  });

  handle('replays:count', () => {
    const config = configService.getConfig();
    return cacheService.getBattlesCount(config.accountId, config.region);
  });

  handle('replays:recent-stats', async (limitRaw) => {
    const config = configService.getConfig();
    const limit = assertOptionalNumber(limitRaw, 'limit', 1000);
    await prepareReplayRatings(config.accountId);
    const groups = cacheService.getRecentBattlesByTank(config.accountId, limit, config.region);
    const rating = aggregateRatings(groups.map(g => ({
      totals: g, expected: g.ambiguous ? undefined : wgData.expForTank(g.tankId ?? wgData.resolveTankId(g.tankKey, '') ?? 0),
    })));
    return { wn8: rating.wn8 ?? 0, wnx: rating.wnx ?? 0, battles: rating.rated };
  });

  handle('replays:map-stats', (sinceMs) => {
    const config = configService.getConfig();
    return cacheService.getReplayMapStats(config.accountId, assertOptionalNumber(sinceMs, 'sinceMs', 0), config.region);
  });

  handle('replays:tank-stats', async (sinceMs) => {
    const config = configService.getConfig();
    await prepareReplayRatings(config.accountId);
    return cacheService.getReplayTankStats(config.accountId, assertOptionalNumber(sinceMs, 'sinceMs', 0),
      wgData.expForTank, wgData.resolveTankId, config.region);
  });

  handle('replays:economy', (days) => {
    const config = configService.getConfig();
    return cacheService.getEconomyByDay(config.accountId, assertOptionalNumber(days, 'days', 30), config.region);
  });

  handle('replays:sessions', async (limit) => {
    const config = configService.getConfig();
    const requested = assertOptionalNumber(limit, 'limit', 30);
    await prepareReplayRatings(config.accountId);
    return getSessions(config.accountId, Math.max(1, Math.min(100, Math.floor(requested))), Date.now(), config.region);
  });

  handle('app:version', () => app.getVersion());

  // app:whats-new — release notes to show after an upgrade. Skipped when setup
  // isn't done yet (no replays folder) or the user already acknowledged this
  // version. First-time setup marks the version seen without showing the modal.
  handle('app:whats-new', (): WhatsNewInfo => {
    const currentVersion = app.getVersion();
    const lastSeen = appState.getLastSeenVersion();
    const { replaysDir } = configService.getConfig();

    if (!replaysDir.trim() || lastSeen === currentVersion) {
      return { show: false, currentVersion, notes: [] };
    }

    const notes = getReleaseNotesSince(lastSeen, currentVersion);
    return { show: notes.length > 0, currentVersion, notes };
  });

  handle('app:mark-version-seen', () => {
    appState.markVersionSeen(app.getVersion());
  });

  handle('update:check', () => updaterService.checkForUpdates());

  handle('dialog:openFolder', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  handle('shell:openExternal', (url) => {
    const urlStr = url as string;
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch {
      throw new Error(`Invalid URL: ${urlStr}`);
    }
    if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) {
      throw new Error(`Disallowed URL protocol: ${parsed.protocol}`);
    }
    return shell.openExternal(urlStr);
  });
}
