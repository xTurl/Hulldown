import type { Goal, Reference, DrillAction, DrillRun } from './drill';
import type { Wn8LabData, Wn8Period } from './wn8-lab';
import type {
  RendererConfig, RendererConfigUpdate, PlayerInfo, Tank, TankDetails, CacheStats,
  ProgressSnapshot, NewsItem, PatchItem, BattleRecord, UpdateInfo, BattleDebrief,
  WeeklyCoachReport, ReplayMapStat, ReplayTankStat, EconomyDay, SessionSummary,
  TodaySession, SessionQuery, SessionReview, DetectedPlayer, ReplayFolderInfo, ReplayScanResult, TankAdvice, WhatsNewInfo,
} from './index';

declare global {
  interface Window {
    api: {
      getConfig(): Promise<RendererConfig>;
      saveConfig(config: RendererConfigUpdate): Promise<void>;
      searchPlayer(username: string, region: string): Promise<{ account_id: number; nickname: string }[]>;
      getPlayerInfo(force?:boolean): Promise<PlayerInfo>;
      getTankList(force?: boolean): Promise<Tank[]>;
      getTankDetails(tankId: number, force?: boolean): Promise<TankDetails>;
      getSavedTankTips(tankId: number): Promise<TankAdvice | null>;
      getLocalTankTips(tankId: number): Promise<TankAdvice | null>;
      clearCache(): Promise<void>;
      clearPlayerInfoCache(): Promise<void>;
      getCacheStats(): Promise<CacheStats>;
      getProgress(): Promise<ProgressSnapshot[]>;
      getNews(): Promise<NewsItem[]>;
      getPatches(): Promise<PatchItem[]>;
      scanReplays(full?: boolean): Promise<ReplayScanResult>;
      detectReplayDirectory(): Promise<string | null>;
      getTodaySession(days?: number, tank?: string): Promise<TodaySession | null>;
      getWn8Lab(period: Wn8Period): Promise<Wn8LabData>;
      getEvidence(selection: number[] | string): Promise<BattleRecord[]>;
      previewDrill(goal: Goal): Promise<Reference | null>;
      training(owner: string, action: DrillAction): Promise<DrillRun | null>;
      drillHistory(offset: number): Promise<{ runs: DrillRun[]; more: boolean }>;
      getSessionReview(query: SessionQuery): Promise<SessionReview>;
      inspectReplayFolder(dir: string): Promise<ReplayFolderInfo>;
      detectPlayer(dir?: string): Promise<DetectedPlayer | null>;
      detectAllPlayers(): Promise<DetectedPlayer[]>;
      getTankMapStats(tankName: string, tankKey?: string, sinceMs?: number): Promise<{ mapName: string; battles: number; winRate: number; avgDamage: number }[]>;
      getBattles(limit?: number, offset?: number): Promise<BattleRecord[]>;
      getBattlesCount(): Promise<number>;
      getRecentStats(limit?: number): Promise<{ wn8: number; wnx: number; battles: number }>;
      getMapStats(sinceMs?: number): Promise<ReplayMapStat[]>;
      getTankRecentStats(sinceMs?: number): Promise<ReplayTankStat[]>;
      getEconomy(days?: number): Promise<EconomyDay[]>;
      getSessions(limit?: number): Promise<SessionSummary[]>;
      selectFolder(): Promise<string | null>;
      openExternal(url: string): Promise<void>;
      checkForUpdates(): Promise<UpdateInfo | null>;
      clearMemCache(): Promise<void>;
      getAppVersion(): Promise<string>;
      getSavedBattleDebrief(arenaId: string): Promise<BattleDebrief | null>;
      getLocalBattleDebrief(arenaId: string): Promise<BattleDebrief>;
      getHistoricalReport(isoWeek: string): Promise<WeeklyCoachReport | null>;
      getLocalWeeklyReport(): Promise<WeeklyCoachReport | null>;
      getReportHistory(limit?: number, offset?: number): Promise<{ isoWeek: string; createdAt: number }[]>;
      getWhatsNew(): Promise<WhatsNewInfo>;
      markVersionSeen(): Promise<void>;
    };
  }
}
