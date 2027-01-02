import type { DiagnosticCommand, DiagnosticStatus, UiCode, Outcome, UiFields } from '../shared/diagnostics';
import type { WgCommand, WgConnection } from '../shared/types/wg-account';
import type { HistoryAction, CreditHistory, CreditAction, CreditOverview, EconomyQuery, EconomyReport } from '../shared/types/economy';
import type { Language } from '../shared/i18n';
import type { BattleIcons, BattleMapResult, MapHistory } from '../shared/types/battle-map';
import type { Goal, Reference, DrillAction, DrillRun } from '../shared/types/drill';
import type { Wn8LabData, Wn8Period } from '../shared/types/wn8-lab';
import type { SetupIcons, FieldIcons } from '../shared/types/tank-setup';
import type { TankPresentation } from '../shared/types/tank-presentation';
import { contextBridge, ipcRenderer } from 'electron';
import type {
  RendererConfig, RendererConfigUpdate, PlayerInfo, Tank, TankDetails, CacheStats,
  ProgressSnapshot, NewsItem, PatchItem, BattleRecord, UpdateInfo, UpdateAction, UpdateProgress, BattleDebrief,
  WeeklyCoachReport, ReplayMapStat, ReplayTankStat, SessionSummary,
  TodaySession, SessionQuery, SessionReview, DetectedPlayer, ReplayFolderInfo, ReplayScanResult, TankAdvice, WhatsNewInfo,
} from '../shared/types';

/**
 * Electron wraps every rejected `ipcRenderer.invoke()` call as
 * `Error invoking remote method 'channel': Error: <original message>`
 * (sometimes with a stack trace appended after a newline). Renderer code
 * should only ever see the original, human-readable message the main
 * process actually threw.
 */
function unwrapIpcError(e: unknown): Error {
  if (!(e instanceof Error)) return new Error(String(e));
  const firstLine = e.message.split('\n')[0];
  const match = firstLine.match(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?(.*)$/);
  return match && match[1] ? new Error(match[1]) : e;
}

// Main assigns operation numbers across renderer reloads. Only a completion
// receipt crosses back into diagnostics. IPC arguments and results are never logged.
const completed = new Map<string, number>();
async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    const {value, operation} = await ipcRenderer.invoke(channel, ...args, { hdRequest: true });
    if (operation) completed.set(channel, operation);
    if (channel === 'config:save') completed.clear();
    return value;
  } catch (e) {
    completed.delete(channel);
    throw unwrapIpcError(e);
  }
}

function diagnosticEvent(code: UiCode, result: Outcome, fields: UiFields): Promise<boolean> {
  const relevant: Partial<Record<UiCode, string>> = {
    'player-loaded':'player:info','vehicles-loaded':'tanks:list','news-view':'news:fetch',
    'scan-applied':'replays:scan', 'scan-unchanged':'replays:scan', 'scan-stale':'replays:scan',
    'session-view':'session:review', 'report-view':'battle:local-debrief', 'map-view':'battle:map',
    'lab-view':'coach:wn8-lab', 'monitor-view':'session:review', 'shots-view':'battle:map', 'hits-view':'battle:map',
  };
  const op = code === 'drill-view' ? Math.max(...['training:current','training:history','training:preview'].map(k=>completed.get(k)??0))
    : completed.get(relevant[code] ?? '');
  return invoke('diagnostics:event', code, result, op ? {...fields,op} : fields);
}
contextBridge.exposeInMainWorld('api', {
  diagnosticEvent,
  diagnostics: (command: DiagnosticCommand): Promise<DiagnosticStatus> => invoke('diagnostics:control', command),
  getConfig: (): Promise<RendererConfig> => invoke('config:get'),
  saveConfig: (config: RendererConfigUpdate): Promise<void> => invoke('config:save', config),
  searchPlayer: (username: string, region: string): Promise<{ account_id: number; nickname: string }[]> =>
    invoke('player:search', username, region),
  wgAccount: (owner: string, command: WgCommand, language: 'en' | 'pl'): Promise<WgConnection> =>
    invoke('wg:account', owner, command, language),
  getPlayerInfo: (force?:boolean): Promise<PlayerInfo> => invoke('player:info',force),
  getTankList: (force?: boolean): Promise<Tank[]> => invoke('tanks:list', force),
  getTankDetails: (tankId: number, force?: boolean): Promise<TankDetails> => invoke('tanks:details', tankId, force),
  getSetupIcons: (): Promise<SetupIcons> => invoke('tanks:setup-icons'),
  getFieldIcons: (): Promise<FieldIcons> => invoke('tanks:field-icons'),
  getTankThumbnails: (keys: string[]): Promise<Record<string, string>> => invoke('tanks:thumbnails', keys),
  getTankPresentation: (): Promise<TankPresentation> => invoke('tanks:presentation'),
  getSavedTankTips: (tankId: number): Promise<TankAdvice | null> => invoke('tanks:saved-tips', tankId),
  getLocalTankTips: (tankId: number, language?: Language): Promise<TankAdvice | null> => invoke('tanks:local-tips', tankId, language),
  clearMemCache: (): Promise<void> => invoke('cache:clearMem'),
  clearPlayerInfoCache: (): Promise<void> => invoke('cache:clearPlayerInfo'),
  clearCache: (): Promise<void> => invoke('cache:clear'),
  getCacheStats: (): Promise<CacheStats> => invoke('cache:stats'),
  getProgress: (): Promise<ProgressSnapshot[]> => invoke('progress:list'),
  getNews: (): Promise<NewsItem[]> => invoke('news:fetch'),
  getPatches: (): Promise<PatchItem[]> => invoke('patches:fetch'),
  detectReplayDirectory: (): Promise<string | null> => invoke('replays:detect-folder'),
  getTodaySession: (days?: number, tank?: string): Promise<TodaySession | null> => invoke('session:today', days, tank),
  getWn8Lab: (period: Wn8Period): Promise<Wn8LabData> => invoke('coach:wn8-lab', period),
  getEvidence: (selection: number[] | string): Promise<BattleRecord[]> => invoke('coach:evidence', selection),
  previewDrill: (goal: Goal): Promise<Reference | null> => invoke('training:preview', goal),
  training: (owner: string, action: DrillAction): Promise<DrillRun | null> => invoke('training:current', owner, action),
  drillHistory: (offset: number): Promise<{ runs: DrillRun[]; more: boolean }> => invoke('training:history', offset),
  getSessionReview: (query: SessionQuery, language?: Language): Promise<SessionReview> => invoke('session:review', query, language),
  inspectReplayFolder: (dir: string): Promise<ReplayFolderInfo> => invoke('replays:inspect-folder', dir),
  detectPlayer: (dir?: string): Promise<DetectedPlayer | null> => invoke('player:detect', dir),
  detectAllPlayers: (): Promise<DetectedPlayer[]> => invoke('player:detect-all'),
  getTankMapStats: (tankName: string, tankKey?: string, sinceMs?: number): Promise<{ mapName: string; battles: number; winRate: number; avgDamage: number }[]> => invoke('replays:tank-maps', tankName, tankKey, sinceMs),
  scanReplays: (full?: boolean): Promise<ReplayScanResult> => invoke('replays:scan', full),
  getBattles: (limit?: number, offset?: number): Promise<BattleRecord[]> => invoke('replays:list', limit, offset),
  getBattlesCount: (): Promise<number> => invoke('replays:count'),
  getRecentStats: (limit?: number): Promise<{ wn8: number | null; wnx: number | null; rated: number; wnxRated: number; wnxFallback: number; wn8Estimated: boolean; wnxEstimated: boolean; battles: number }> => invoke('replays:recent-stats', limit),
  getMapHistory: (map: string, days: number): Promise<MapHistory> => invoke('replays:map-history', map, days),
  getMapStats: (sinceMs?: number): Promise<ReplayMapStat[]> => invoke('replays:map-stats', sinceMs),
  getTankRecentStats: (sinceMs?: number): Promise<ReplayTankStat[]> => invoke('replays:tank-stats', sinceMs),
  creditHistory: (owner: string, action: HistoryAction): Promise<CreditHistory> => invoke('economy:history', owner, action),
  creditGoals: (owner: string, action: CreditAction): Promise<CreditOverview> => invoke('economy:goals', owner, action),
  getEconomy: (query: EconomyQuery): Promise<EconomyReport> => invoke('replays:economy', query),
  getSessions: (limit?: number, before?: number): Promise<SessionSummary[]> => invoke('replays:sessions', limit, before),
  selectFolder: (): Promise<string | null> => invoke('dialog:openFolder'),
  openExternal: (url: string): Promise<void> => invoke('shell:openExternal', url),
  checkForUpdates: (): Promise<UpdateInfo | null> => invoke('update:check'),
  controlUpdate: (action: UpdateAction): Promise<boolean> => invoke('update:control', action),
  onUpdateProgress: (callback: (progress: UpdateProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: UpdateProgress) => callback(progress);
    ipcRenderer.on('update:progress', listener);
    return () => { ipcRenderer.removeListener('update:progress', listener); };
  },
  getAppVersion: (): Promise<string> => invoke('app:version'),
  getSavedBattleDebrief: (arenaId: string): Promise<BattleDebrief | null> => invoke('battle:saved-debrief', arenaId),
  getLocalBattleDebrief: (arenaId: string, language?: Language): Promise<BattleDebrief> => invoke('battle:local-debrief', arenaId, language),
  getBattleIcons: (tankKey: string): Promise<BattleIcons> => invoke('battle:icons', tankKey),
  getBattleMap: (arenaId: string): Promise<BattleMapResult> => invoke('battle:map', arenaId),
  getHistoricalReport: (isoWeek: string): Promise<WeeklyCoachReport | null> => invoke('coach:historical-report', isoWeek),
  getLocalWeeklyReport: (language?: Language): Promise<WeeklyCoachReport | null> => invoke('coach:local-report', language),
  getReportHistory: (limit?: number, offset?: number): Promise<{ isoWeek: string; createdAt: number }[]> => invoke('coach:report-history', limit, offset),
  getWhatsNew: (): Promise<WhatsNewInfo> => invoke('app:whats-new'),
  markVersionSeen: (): Promise<void> => invoke('app:mark-version-seen'),
});

void diagnosticEvent('preload-ready', 'ok', {}).catch(() => {});
