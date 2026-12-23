import type { Goal, Reference, DrillAction, DrillRun } from '../shared/types/drill';
import type { Wn8LabData, Wn8Period } from '../shared/types/wn8-lab';
import { contextBridge, ipcRenderer } from 'electron';
import type {
  RendererConfig, RendererConfigUpdate, PlayerInfo, Tank, TankDetails, CacheStats,
  ProgressSnapshot, NewsItem, PatchItem, BattleRecord, UpdateInfo, BattleDebrief,
  WeeklyCoachReport, ReplayMapStat, ReplayTankStat, EconomyDay, SessionSummary,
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

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args).catch((e: unknown) => { throw unwrapIpcError(e); });
}

contextBridge.exposeInMainWorld('api', {
  getConfig: (): Promise<RendererConfig> => invoke('config:get'),
  saveConfig: (config: RendererConfigUpdate): Promise<void> => invoke('config:save', config),
  searchPlayer: (username: string, region: string): Promise<{ account_id: number; nickname: string }[]> =>
    invoke('player:search', username, region),
  getPlayerInfo: (force?:boolean): Promise<PlayerInfo> => invoke('player:info',force),
  getTankList: (force?: boolean): Promise<Tank[]> => invoke('tanks:list', force),
  getTankDetails: (tankId: number, force?: boolean): Promise<TankDetails> => invoke('tanks:details', tankId, force),
  getSavedTankTips: (tankId: number): Promise<TankAdvice | null> => invoke('tanks:saved-tips', tankId),
  getLocalTankTips: (tankId: number): Promise<TankAdvice | null> => invoke('tanks:local-tips', tankId),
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
  getSessionReview: (query: SessionQuery): Promise<SessionReview> => invoke('session:review', query),
  inspectReplayFolder: (dir: string): Promise<ReplayFolderInfo> => invoke('replays:inspect-folder', dir),
  detectPlayer: (dir?: string): Promise<DetectedPlayer | null> => invoke('player:detect', dir),
  detectAllPlayers: (): Promise<DetectedPlayer[]> => invoke('player:detect-all'),
  getTankMapStats: (tankName: string, tankKey?: string, sinceMs?: number): Promise<{ mapName: string; battles: number; winRate: number; avgDamage: number }[]> => invoke('replays:tank-maps', tankName, tankKey, sinceMs),
  scanReplays: (full?: boolean): Promise<ReplayScanResult> => invoke('replays:scan', full),
  getBattles: (limit?: number, offset?: number): Promise<BattleRecord[]> => invoke('replays:list', limit, offset),
  getBattlesCount: (): Promise<number> => invoke('replays:count'),
  getRecentStats: (limit?: number): Promise<{ wn8: number; wnx: number; battles: number }> => invoke('replays:recent-stats', limit),
  getMapStats: (sinceMs?: number): Promise<ReplayMapStat[]> => invoke('replays:map-stats', sinceMs),
  getTankRecentStats: (sinceMs?: number): Promise<ReplayTankStat[]> => invoke('replays:tank-stats', sinceMs),
  getEconomy: (days?: number): Promise<EconomyDay[]> => invoke('replays:economy', days),
  getSessions: (limit?: number): Promise<SessionSummary[]> => invoke('replays:sessions', limit),
  selectFolder: (): Promise<string | null> => invoke('dialog:openFolder'),
  openExternal: (url: string): Promise<void> => invoke('shell:openExternal', url),
  checkForUpdates: (): Promise<UpdateInfo | null> => invoke('update:check'),
  getAppVersion: (): Promise<string> => invoke('app:version'),
  getSavedBattleDebrief: (arenaId: string): Promise<BattleDebrief | null> => invoke('battle:saved-debrief', arenaId),
  getLocalBattleDebrief: (arenaId: string): Promise<BattleDebrief> => invoke('battle:local-debrief', arenaId),
  getHistoricalReport: (isoWeek: string): Promise<WeeklyCoachReport | null> => invoke('coach:historical-report', isoWeek),
  getLocalWeeklyReport: (): Promise<WeeklyCoachReport | null> => invoke('coach:local-report'),
  getReportHistory: (limit?: number, offset?: number): Promise<{ isoWeek: string; createdAt: number }[]> => invoke('coach:report-history', limit, offset),
  getWhatsNew: (): Promise<WhatsNewInfo> => invoke('app:whats-new'),
  markVersionSeen: (): Promise<void> => invoke('app:mark-version-seen'),
});
