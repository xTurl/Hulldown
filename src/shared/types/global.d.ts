import type { DiagnosticCommand, DiagnosticStatus, UiCode, Outcome, UiFields } from '../diagnostics';
import type { WgCommand, WgConnection } from './wg-account';
import type { HistoryAction, CreditHistory, CreditAction, CreditOverview, EconomyQuery, EconomyReport } from './economy';
import type { Language } from '../i18n';
import type { BattleIcons, BattleMapResult, MapHistory } from './battle-map';
import type { Goal, Reference, DrillAction, DrillRun } from './drill';
import type { Wn8LabData, Wn8Period } from './wn8-lab';
import type { SetupIcons, FieldIcons } from './tank-setup';
import type { TankPresentation } from './tank-presentation';
import type {
  RendererConfig, RendererConfigUpdate, PlayerInfo, Tank, TankDetails, CacheStats,
  ProgressSnapshot, NewsItem, PatchItem, BattleRecord, UpdateInfo, UpdateAction, UpdateProgress, BattleDebrief,
  WeeklyCoachReport, ReplayMapStat, ReplayTankStat, SessionSummary,
  TodaySession, SessionQuery, SessionReview, DetectedPlayer, ReplayFolderInfo, ReplayScanResult, TankAdvice, WhatsNewInfo,
} from './index';

declare global {
  interface Window {
    api: {
      diagnosticEvent(code: UiCode, result: Outcome, fields: UiFields): Promise<boolean>;
      diagnostics(command: DiagnosticCommand): Promise<DiagnosticStatus>;
      getConfig(): Promise<RendererConfig>;
      saveConfig(config: RendererConfigUpdate): Promise<void>;
      searchPlayer(username: string, region: string): Promise<{ account_id: number; nickname: string }[]>;
      getPlayerInfo(force?:boolean): Promise<PlayerInfo>;
      getTankList(force?: boolean): Promise<Tank[]>;
      getTankDetails(tankId: number, force?: boolean): Promise<TankDetails>;
      getSetupIcons(): Promise<SetupIcons>;
      getFieldIcons(): Promise<FieldIcons>;
      getTankThumbnails(keys: string[]): Promise<Record<string, string>>;
      getTankPresentation(): Promise<TankPresentation>;
      getSavedTankTips(tankId: number): Promise<TankAdvice | null>;
      getLocalTankTips(tankId: number, language?: Language): Promise<TankAdvice | null>;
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
      getSessionReview(query: SessionQuery, language?: Language): Promise<SessionReview>;
      inspectReplayFolder(dir: string): Promise<ReplayFolderInfo>;
      detectPlayer(dir?: string): Promise<DetectedPlayer | null>;
      detectAllPlayers(): Promise<DetectedPlayer[]>;
      getTankMapStats(tankName: string, tankKey?: string, sinceMs?: number): Promise<{ mapName: string; battles: number; winRate: number; avgDamage: number }[]>;
      getBattles(limit?: number, offset?: number): Promise<BattleRecord[]>;
      getBattlesCount(): Promise<number>;
      getRecentStats(limit?: number): Promise<{ wn8: number | null; wnx: number | null; rated: number; wnxRated: number; wnxFallback: number; wn8Estimated: boolean; wnxEstimated: boolean; battles: number }>;
      getMapHistory(map: string, days: number): Promise<MapHistory>;
      getMapStats(sinceMs?: number): Promise<ReplayMapStat[]>;
      getTankRecentStats(sinceMs?: number): Promise<ReplayTankStat[]>;
      wgAccount(owner: string, command: WgCommand, language: 'en' | 'pl'): Promise<WgConnection>;
      creditHistory(owner: string, action: HistoryAction): Promise<CreditHistory>;
      creditGoals(owner: string, action: CreditAction): Promise<CreditOverview>;
      getEconomy(query: EconomyQuery): Promise<EconomyReport>;
      getSessions(limit?: number, before?: number): Promise<SessionSummary[]>;
      selectFolder(): Promise<string | null>;
      openExternal(url: string): Promise<void>;
      controlUpdate(action: UpdateAction): Promise<boolean>;
      onUpdateProgress(callback: (progress: UpdateProgress) => void): () => void;
      checkForUpdates(): Promise<UpdateInfo | null>;
      clearMemCache(): Promise<void>;
      getAppVersion(): Promise<string>;
      getSavedBattleDebrief(arenaId: string): Promise<BattleDebrief | null>;
      getLocalBattleDebrief(arenaId: string, language?: Language): Promise<BattleDebrief>;
      getBattleIcons(tankKey: string): Promise<BattleIcons>;
      getBattleMap(arenaId: string): Promise<BattleMapResult>;
      getHistoricalReport(isoWeek: string): Promise<WeeklyCoachReport | null>;
      getLocalWeeklyReport(language?: Language): Promise<WeeklyCoachReport | null>;
      getReportHistory(limit?: number, offset?: number): Promise<{ isoWeek: string; createdAt: number }[]>;
      getWhatsNew(): Promise<WhatsNewInfo>;
      markVersionSeen(): Promise<void>;
    };
  }
}
