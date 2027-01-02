import { diag, diagnostics, saveReport, trace } from '../services/diagnostics';
import { policy, commandSchema, eventSchema } from '../services/diagnostic-policy';
import { SESSION_DAYS } from '../../shared/utils/periods';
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
import { changeWgPlayer, wgAccount } from '../services/wg-account';
import { recordWgResult } from '../services/wg-diagnostics';
import { creditHistory, recordBalance } from '../services/credit-history';
import { creditOverview } from '../services/credit-goals';
import { getEconomy } from '../services/economy';
import { getSessionReport } from '../services/session-report';
import { detectReplayDirectory } from '../services/wot-cache';
import { controlUpdate } from '../services/windows-update';
import * as updaterService from '../services/updater';
import { includesEstimatedWnx, reportWnx } from '../services/wnx-reports';
import { aggregateRatings, validExpected } from '../../shared/utils/wn8';
import {
  historyArgs, wgAccountArgs, assertString, assertNumber, assertOptionalNumber, assertConfig, assertBoolean, sessionQuerySchema, economyQuerySchema, creditActionSchema, languageSchema,
  labPeriodSchema, sessionCursor, mapHistoryArgs, evidenceSchema, goalSchema, drillActionSchema, historyOffsetSchema, updateArgs, setupIconsArgs, battleIconsArgs, thumbnailArgs, externalLinkArgs,
} from './validators';
import type { TankDetails, WhatsNewInfo, UpdateProgress } from '../../shared/types';
import * as appState from '../services/app-state';
import { getReleaseNotesSince } from '../../shared/release-notes';
import { getHistoricalReport, getSavedBattleDebrief, parseSavedAdvice } from '../coach/report-history';
import { getLocalBattleDebrief, getLocalTankTips, getLocalWeeklyReport } from '../coach/local-coach';
import { getMapHistory } from '../services/map-history';
import { getBattleMap } from '../services/battle-map';
import { prepareReplayRatings, readPlayerInfo, readTankDetails, readTankList } from '../services/public-stats';
import { readSetupIcons } from '../services/setup-icons';
import { readBattleIcons, readFieldIcons, readTankThumbnails } from '../services/game-icons';
import { readTankPresentation } from '../services/tank-presentation';

function forceRefresh(raw: unknown) {
  return raw === undefined ? false : assertBoolean(raw, 'force');
}

export function registerHandlers(allowed: (event: Electron.IpcMainInvokeEvent) => boolean,
  notifyUpdate: (progress: UpdateProgress) => void = () => {}): void {
  function handle(channel: keyof typeof policy, fn: (...args: unknown[]) => unknown): void {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!allowed(event)) throw new Error('Untrusted application frame.');
      const bridge = (args.at(-1) as { hdRequest?: boolean } | undefined)?.hdRequest === true;
      if (bridge) args.pop();
      let operation = 0;
      const value = await trace(channel, op => {
        operation = op;
        return fn(...args);
      }, channel === 'wg:account' && (args[1] === 'connect' || args[1] === 'connectSaved') ? 220000 : undefined);
      return bridge ? { operation, value } : value;
    });
  }

  handle('diagnostics:event', (...args) => {
    const parsed = eventSchema.safeParse(args);
    const log = diagnostics();
    if (!log || !parsed.success) return false;
    const [code, result, fields] = parsed.data;
    if (code === 'vue-ready' || code === 'preload-ready') log.rendererReady(code === 'vue-ready' ? 'vue' : 'preload');
    const area = code.startsWith('scan-') ? 'scan' : code==='drill-view' ? 'training'
      : ['map-view','shots-view','hits-view'].includes(code) ? 'map' : 'ui';
    if (result==='ok' || result==='empty') log.record(area,'ui-commit','detail',fields);
    return log.record(area, code, result,
      code === 'problem' ? { ...fields, lastOp: log.significant } : fields);
  });
  handle('diagnostics:control', async raw => {
    const command = commandSchema.parse(raw);
    const log = diagnostics()!;
    const status = await log.control(command);
    if (command.action !== 'export') return status;
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString();
    const name = 'Hulldown-diagnostics-' + local.slice(0, 10) + '-' + local.slice(11, 16).replace(':','') + '.txt';
    const epoch = log.epoch;
    const report = log.report();
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: name, filters: [{ name: 'TXT', extensions: ['txt'] }],
    });
    // The target always comes from the native dialog in the main process.
    status.export = canceled || !filePath || epoch !== log.epoch ? 'cancel' : await saveReport(filePath, report);
    return status;
  });
  handle('config:get', () => {
    const cfg = configService.getRendererConfig();
    diag('data', 'configuration', cfg.recoveryRequired ? 'warn' : cfg.accountId ? 'ok' : 'empty',
      { auto: cfg.autoRefresh, owner: !!cfg.accountId, found: !!cfg.replaysDir });
    return cfg;
  });

  handle('config:save', async (config) => {
    const prev = configService.getConfig();
    const validated = assertConfig(config);
    const removeKey = (config as Record<string, unknown>).removeClaudeApiKey === true;
    const recover = (config as Record<string, unknown>).recoverConfig === true;
    if (prev.accountId && (prev.accountId !== validated.accountId || prev.region !== validated.region)) changeWgPlayer();
    configService.saveConfig(validated, removeKey, recover);
    if (prev.accountId !== validated.accountId || prev.region !== validated.region) {
      const log = diagnostics();
      // Invalidate pending public requests before any asynchronous log maintenance.
      wgData.clearMemCache();
      const clearing = prev.accountId && log ? log.reset(log.settings.enabled) : undefined;
      cacheService.clearPlayerInfoCache();
      // Vehicle lists already have owner IDs. Preserve the previous player's
      // offline lookups when switching accounts.
      if (prev.accountId === validated.accountId) cacheService.clearWgDataCache(validated.accountId);
      if (clearing) await clearing;
      log?.profileChange(prev.region !== validated.region, validated.autoRefresh);
    }
    diag('data', 'configuration', 'ok', { auto: validated.autoRefresh, changed: prev.replaysDir !== validated.replaysDir });
    if (prev.replaysDir !== validated.replaysDir || prev.region !== validated.region)
      replayScan.resetScanState(validated.accountId);
  });

  handle('player:search', (username, region) =>
    wgService.searchPlayer(assertString(username, 'username'), wgData.WG_API_KEY, assertString(region, 'region'))
  );

  handle('wg:account', (...args) => {
    const parsed = wgAccountArgs.safeParse(args);
    if (!parsed.success) throw new Error('Invalid WG request.');
    const [owner, command, language] = parsed.data;
    const player = activePlayer(owner);
    return wgAccount(player, command, language).then(result => {
      activePlayer(owner);
      recordWgResult(command, result);
      if (result.linked && result.snapshot && !result.issue && command !== 'cancel') {
        try { recordBalance(player, result.snapshot); }
        catch { result.historyFailed = true; }
      }
      return result;
    });
  });
  handle('player:info', force => readPlayerInfo(configService.getConfig(), forceRefresh(force)));
  handle('tanks:list', force => readTankList(configService.getConfig(), forceRefresh(force)));
  handle('tanks:details', (tankId, force) =>
    readTankDetails(configService.getConfig(), assertNumber(tankId, 'tankId'), forceRefresh(force))
  );
  handle('tanks:setup-icons', (...args) => {
    setupIconsArgs.parse(args);
    return readSetupIcons(configService.getConfig().replaysDir);
  });

  handle('battle:icons', (...args) => {
    const [key] = battleIconsArgs.parse(args);
    return readBattleIcons(configService.getConfig().replaysDir, key);
  });
  handle('tanks:field-icons', (...args) => {
    setupIconsArgs.parse(args);
    return readFieldIcons(configService.getConfig().replaysDir);
  });
  handle('tanks:presentation', (...args) => {
    setupIconsArgs.parse(args);
    return readTankPresentation(configService.getConfig().replaysDir);
  });
  handle('tanks:thumbnails', (...args) => {
    const [keys] = thumbnailArgs.parse(args);
    return readTankThumbnails(configService.getConfig().replaysDir, keys);
  });

  handle('tanks:saved-tips', tankId => {
    const owner = configService.getConfig();
    const saved = cacheService.getTankDetails(assertNumber(tankId, 'tankId'), owner)?.data as Partial<TankDetails> | undefined;
    return parseSavedAdvice(saved?.recommendations);
  });
  handle('tanks:local-tips', (tankId, language) => {
    const { accountId, region } = playerWithVehicles();
    return getLocalTankTips(accountId, assertNumber(tankId, 'tankId'), region, languageSchema.parse(language));
  });
  handle('battle:local-debrief', (arenaId, language) => {
    const { accountId, region } = playerWithVehicles();
    return getLocalBattleDebrief(accountId, assertString(arenaId, 'arenaId'), region, languageSchema.parse(language));
  });
  handle('replays:map-history', (...args) => getMapHistory(playerWithVehicles(), ...mapHistoryArgs.parse(args)));
  handle('battle:map', arenaId => getBattleMap(playerWithVehicles(), assertString(arenaId, 'arenaId')));
  handle('battle:saved-debrief', arenaId =>
    getSavedBattleDebrief(configService.getConfig().accountId, assertString(arenaId, 'arenaId'))
  );
  handle('coach:local-report', (language) => {
    const { accountId, region } = playerWithVehicles();
    return getLocalWeeklyReport(accountId, new Date(), region, languageSchema.parse(language));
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

  function activePlayer(owner?: string) {
    const config = configService.getConfig();
    if (!config.accountId || (owner !== undefined && owner !== `${config.region}:${config.accountId}`))
      throw new Error('The active player changed.');
    return config;
  }
  function playerWithVehicles(owner?: string) {
    const config = activePlayer(owner);
    wgData.restoreVehicleLookups(config.accountId, config.region);
    return config;
  }
  function playerWithRatings(owner?: string) {
    const config = playerWithVehicles(owner);
    wgData.getExpectedStatus();
    return config;
  }
  handle('coach:wn8-lab', raw => {
    const { accountId, region } = activePlayer();
    return getWn8Lab(accountId, labPeriodSchema.parse(raw), new Date(), region);
  });
  handle('coach:evidence', raw => {
    const selection = evidenceSchema.parse(raw);
    const { accountId, region } = playerWithRatings();
    const rows = typeof selection === 'string'
      ? [getBattleByArenaId(accountId, selection, region)].filter(b => b !== null)
      : getEvidence(accountId, selection, region);
    return rows.map(enrichBattle);
  });
  handle('training:preview', raw => previewDrill(playerWithRatings(), goalSchema.parse(raw)));
  handle('training:current', (owner, raw) => {
    const player = playerWithRatings(assertString(owner, 'player'));
    const action = drillActionSchema.parse(raw);
    const run = training(player, action);
    diag('training', 'drill-' + action.type, run ? 'ok' : 'empty', { count: run?.battles.length, complete: !!run?.finished });
    return run;
  });
  handle('training:history', offset => drillHistory(playerWithRatings(), historyOffsetSchema.parse(offset)));

  handle('session:review', (raw, language) => {
    const query = sessionQuerySchema.parse(raw);
    const { accountId, region } = playerWithVehicles();
    const review = getSessionReview(accountId, query, new Date(), region, languageSchema.parse(language));
    const sample = query.reportsOnly ? review.reports : review.combined;
    diag('data', 'session-sample', sample.rated > sample.battles || sample.wnxRated > sample.battles ? 'warn'
      : review.count ? 'ok' : 'empty', { full: !!query.reportsOnly, total: review.total, count: sample.battles,
      rows: review.rows.length, reports: review.reports.battles, rated: sample.rated,
      wnxRated: sample.wnxRated, fallback: sample.wnxFallback });
    return review;
  });

  handle('session:today', async (daysRaw, tankRaw) => {
    const config = configService.getConfig();
    const days = assertOptionalNumber(daysRaw, 'days', 1);
    if (!SESSION_DAYS.some(range => range === days)) throw new Error('Unsupported session range');
    const tank = tankRaw ? assertString(tankRaw, 'tankKey') : undefined;
    await prepareReplayRatings(config);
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
    await prepareReplayRatings(config);

    return battles.map(enrichBattle);
  });

  handle('replays:count', () => {
    const config = configService.getConfig();
    return cacheService.getBattlesCount(config.accountId, config.region);
  });

  handle('replays:recent-stats', async (limitRaw) => {
    const config = configService.getConfig();
    const limit = assertOptionalNumber(limitRaw, 'limit', 1000);
    await prepareReplayRatings(config);
    const groups = cacheService.getRecentBattlesByTank(config.accountId, limit, config.region);
    const samples = groups.map(g => {
      const id = g.ambiguous ? undefined : g.tankId ?? wgData.resolveTankId(g.tankKey, '');
      return { totals: g, expected: id ? wgData.expForTank(id) : undefined, ...reportWnx(id, g) };
    });
    const wn8Estimated = samples.some(s => (s.totals.estimated ?? 0) > 0 && validExpected(s.expected));
    const wnxEstimated = samples.some(s => includesEstimatedWnx(s, s.totals.estimated ?? 0));
    return { ...aggregateRatings(samples), wn8Estimated, wnxEstimated, battles: groups.reduce((sum, g) => sum + g.battles, 0) };
  });

  handle('replays:map-stats', (sinceMs) => {
    const config = configService.getConfig();
    wgData.restoreVehicleLookups(config.accountId, config.region);
    return cacheService.getReplayMapStats(config.accountId, assertOptionalNumber(sinceMs, 'sinceMs', 0), config.region);
  });

  handle('replays:tank-stats', async (sinceMs) => {
    const config = configService.getConfig();
    await prepareReplayRatings(config);
    return cacheService.getReplayTankStats(config.accountId, assertOptionalNumber(sinceMs, 'sinceMs', 0),
      wgData.expForTank, wgData.resolveTankId, config.region);
  });

  handle('economy:history', (...args) => {
    const [owner, action] = historyArgs.parse(args);
    return creditHistory(activePlayer(owner), action);
  });

  handle('economy:goals', (owner, raw) =>
    creditOverview(activePlayer(assertString(owner, 'player')), creditActionSchema.parse(raw)));

  handle('replays:economy', (raw) => {
    const query = economyQuerySchema.parse(raw);
    const { accountId, region } = configService.getConfig();
    wgData.restoreVehicleLookups(accountId, region);
    return getEconomy(accountId, query, region);
  });

  handle('replays:sessions', async (limit, cursor) => {
    const before = sessionCursor.parse(cursor);
    const config = configService.getConfig();
    const requested = assertOptionalNumber(limit, 'limit', 30);
    await prepareReplayRatings(config);
    return getSessions(config.accountId, Math.max(1, Math.min(100, Math.floor(requested))), Math.min(Date.now(), before ? before - 1 : Infinity), config.region);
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
  handle('update:control', (...args) => controlUpdate(updateArgs.parse(args)[0], notifyUpdate));

  handle('dialog:openFolder', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  handle('shell:openExternal', (...args) => {
    const result = externalLinkArgs.safeParse(args);
    if (!result.success) throw new Error('Disallowed external link');
    return shell.openExternal(result.data[0]);
  });
}
