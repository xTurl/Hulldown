import type { SESSION_DAYS } from '../utils/periods';
import type { TankSetup } from './tank-setup';

export type UpdateAction = 'download' | 'cancel' | 'install';
export type UpdateProgress =
  | { phase: 'available' | 'verifying' | 'ready' | 'installing' | 'error' }
  | { phase: 'downloading'; received: number; total: number };

export interface UpdateInfo {
  progress?: UpdateProgress;
  version: string;
  releaseUrl: string;
  downloadUrl: string | null;
}

export interface ReleaseNote {
  version: string;
  title: string;
  highlights: string[];
}

export interface WhatsNewInfo {
  show: boolean;
  currentVersion: string;
  notes: ReleaseNote[];
}

export interface AppConfig {
  accountId: number;
  username: string;
  region: string;
  replaysDir: string;
  autoRefresh: boolean;
}

// The renderer can offer to remove a legacy credential without receiving it.
export interface RendererConfig extends AppConfig {
  hasClaudeApiKey: boolean;
  recoveryRequired?: boolean;
}

export interface RendererConfigUpdate extends AppConfig {
  removeClaudeApiKey?: boolean;
  recoverConfig?: boolean;
}

export interface CombatCounters {
  shots: number;
  hits: number;
  pens: number;
  damageReceived: number;
  damageBlocked: number;
}

// WG publishes a rounded average for blocking, so only local pairs have that total.
export type CounterCombat = CombatCounters | (Omit<CombatCounters, 'damageBlocked'> & {
  damageBlocked?: undefined;
  wgBaseline: true;
});

/** Supplementary evidence for a partial replay. Never used as full report data. */
export interface LocalBattleDetails {
  lifeTime?: number;
  lifeSource?: 'log' | 'dossier';
  duration?: number;
  durationLimit?: number;
  credits?: number;
  netCredits?: number;
}

export interface BattleRecord extends CombatCounters {
  id: number;
  accountId: number;
  arenaId: string;
  playedAt: number;
  updatedAt?: number | null;
  localDetails?: LocalBattleDetails;
  /** Only available for a single battle bracketed by matching tank counters. */
  counterDetails?: { xp: number; combat?: CounterCombat };
  /** Shared counters for the whole gap, never a score for this row. */
  counterGroup?: {
    source: 'wg' | 'dossier'; count: number; included: boolean; first: number; last: number;
    wins: number; losses: number; draws: number; damage: number; assist: number; kills: number;
  };
  /** WoT compact vehicle descriptor, available in result blocks. */
  tankId?: number;
  /** One arena can contain several vehicle results in Frontline. */
  vehicleCount?: number;
  /** Only bonus type 1 is covered by the random battle dossier. */
  bonusType?: number;
  source?: 'replay' | 'report' | 'dossier' | 'wg';
  tankKey: string;
  tankName: string;
  tankType?: string;
  tankTier?: number;
  tankIsPremium?: boolean;
  /** Pre-computed by the main process using proper WN8 formula + XVM expected values. */
  wn8?: number;
  wnx?: number;
  wnxFallback?: boolean;
  /** Separate from the radio + tracking counters used to reconcile missing battles. */
  stunAssist?: number | null;
  mapName: string;
  battleType: string;
  result: 'win' | 'loss' | 'draw' | 'incomplete';
  damage: number;
  assist: number;
  kills: number;
  spotted: number;
  xp: number;
  credits: number;
  survived: boolean;
  duration: number;
  droppedCapture: number;
  repairCost: number;
  ammoCost?: number | null;
  consumableCost?: number | null;
  netCredits: number;
  markOfMastery: number;
  marksOnGun: number;
  lifeTime: number;
  achievements: number[];
  /** True when the player left before the battle ended locally (no block1 in the replay). */
  abandoned: boolean;
  /**
   * True when core stats were reconstructed by diffing local or WG API
   * cumulative tank stats across two snapshots, rather than read directly from
   * a replay file. Only ever set on `abandoned` battles.
   */
  statsEstimated: boolean;
}

export interface PlayerStats {
  battles: number;
  wins: number;
  damage_dealt: number;
  frags: number;
  survived_battles: number;
  spotted: number;
  xp: number;
  dropped_capture_points: number;
}

export interface PlayerInfo {
  accountId: number;
  region?: string;
  username: string;
  wtr?: number;
  personalRating?: number;
  createdAt?: number;
  lastBattle?: number;
  statistics: PlayerStats;
  tankStatsPartial?: boolean;
  wn8RatedBattles?: number;
  xvmStale?: boolean;
  wnxRatedBattles?: number;
  wnxFallback?: number;
  wnxUpdatedAt?: number;
  wn8?: number;
  wnx?: number;
}

export interface Tank {
  tankId: number;
  imageKey?: string;
  name: string;
  tier: number;
  type: string;
  nation: string;
  isPremium: boolean;
  battles: number;
  wins: number;
  winRate: number;
  wn8: number;
  wnx: number | null;
  wnxFallback?: boolean;
  wnxUpdatedAt?: number;
  /** XVM coverage applies only to classic WN8. */
  hasExpectedValues: boolean;
  avgDamage: number;
  avgDamageAssisted: number | null;
  avgDamageAssistedTrack: number | null;
  /** Rounded once across both components. Absent from older cached details. */
  avgAssist?: number | null;
  avgDamageBlocked: number | null;
  avgFrags: number;
  avgSpots: number;
  survivalRate: number;
  avgXp: number;
}

export interface MapStat {
  mapId: string;
  mapName: string;
  battles: number;
  wins: number;
  winRate: number;
  avgDamage: number;
}

export interface ShootingRate {
  kind: 'accuracy' | 'penetration';
  count: number;
  total: number;
  battles: number;
  excluded: number;
  previous?: { percent: number; battles: number };
}

export interface CoachLesson {
  strength?: string;
  focus?: string;
  /** Topic for navigation only. No individual hit is attributed to the aggregate. */
  topic?: 'unseen' | 'incoming';
  next: string;
}

export interface BattleContext {
  unseen?: number;
  opponents: { name: string; dealt: number; taken: number; hits: number; pens: number; incoming: number }[];
  moments: { time: number; kind: 'kill' | 'alone' | 'death'; name?: string; allies: number; enemies: number }[];
}

export interface TankAdvice {
  lesson?: CoachLesson;
  shooting?: ShootingRate[];
  tips: string[];
  summary: string;
  strengths: string[];
  weaknesses: string[];
  generatedAt: number;
}

export interface TankDetails extends Tank {
  setup?: TankSetup;
  updatedAt?: number;
  stale?: boolean;
  mapStats: MapStat[];
  recommendations: TankAdvice | null;
  rawStats: Record<string, number>;
}

export interface CacheStats {
  tanks: number;
  lastSync: string | null;
}

export interface NewsItem {
  title: string;
  link: string;
  pubDate: string;
  pubTimestamp: number;
  description: string;
  isEvent: boolean;
  patchType: PatchItem['patchType'] | null;
  version: string | null;
}

export interface PatchItem {
  title: string;
  link: string;
  pubDate: string;
  pubTimestamp: number;
  description: string;
  version: string | null;
  patchType: 'update' | 'hotfix' | 'micropatch';
}

export interface BattleDebrief {
  /** Local result only. Used to check the open row after a correction. */
  rowId?: number;
  lesson?: CoachLesson;
  comparison?: string;
  context?: BattleContext;
  shooting?: ShootingRate[];
  summary: string;
  wentWell: string[];
  wentWrong: string[];
  tips: string[];
  generatedAt: number;  // ms timestamp
  model: string;        // local analysis version or historical model ID
}

export interface ProgressSnapshot {
  id: number;
  takenAt: number;
  wn8RatedBattles?: number | null;
  battles: number;
  wn8: number;
  wnx: number | null;
  wnxRatedBattles?: number | null;
  winRate: number;
  // Raw cumulative stats — used for accurate session delta computation
  rawWins: number;
  rawDamage: number;
  rawFrags: number;
  rawSurvived: number;
  rawXp: number;
  rawSpotted: number;
  rawDroppedCp: number;
}

// ---------------------------------------------------------------------------
// Replay analytics — aggregates computed in the main process and consumed by
// the renderer via IPC.
// ---------------------------------------------------------------------------

export interface ReplayMapStat {
  wnx?: number | null; wnxRated?: number; wnxFallback?: number;
  mapName: string; battles: number; wins: number; winRate: number;
  losses: number; draws: number; reports: number;
  avgDamage: number; avgKills: number; avgAssist: number; avgSpotted: number;
}

export interface ReplayTankStat {
  practice?: {
    tier?: number; hourly: number | null; timed: number; variation: number | null;
    early: number; clocks: number; zero: number; marks: number; combined: number;
    poorPen: number; eligiblePen: number;
  };
  wnxRated?: number;
  wnxFallback?: boolean;
  tankId?: number; wn8: number | null; wnx: number | null; hasExpectedValues: boolean; survivalRate: number;
  tankName: string; tankKey: string; battles: number; wins: number; winRate: number;
  losses: number; draws: number; reports: number;
  avgDamage: number; avgKills: number; avgAssist: number; avgSpots: number; avgBlocked: number;
  netCredits: number; bestMastery: number;
}

export interface EconomyDay {
  day: string; battles: number; wins: number;
  netCredits: number; grossCredits: number; totalRepairs: number;
}

export interface SessionSummary {
  wn8Estimated: boolean;
  wnxEstimated: boolean;
  wn8?: number | null; wnx?: number | null; rated?: number; wnxRated?: number; wnxFallback?: number;
  sessionNum: number; startedAt: number; endedAt: number;
  total: number; reports: number; losses: number; draws: number;
  battles: number; wins: number; winRate: number;
  avgDamage: number; avgKills: number; netCredits: number;
  totalDamage: number; totalFrags: number; totalSpotted: number;
  totalDropped: number; totalAssist: number;
}

export interface SessionFigures {
  wn8: number | null;
  wnx: number | null;
  rated: number;
  wnxRated: number;
  wnxFallback: number;
  battles: number; wins: number; losses: number; draws: number; winRate: number;
  avgDamage: number; avgAssist: number; avgFrags: number; avgSpots: number;
  survivalRate: number; tankCount: number;
  totalDamage: number; totalWins: number; totalFrags: number;
  totalSpotted: number; totalDropped: number; totalNetCredits: number;
}

export interface TodaySession {
  total: number;
  reports: SessionFigures;
  combined: SessionFigures;
  tanks: { key: string; name: string; starts?: number; tankId?: number; tier?: number; type?: string }[];
}

export type SessionPeriod = 'last' | typeof SESSION_DAYS[number] | 'all' | 'library';
export type SessionSort = 'playedAt' | 'tankName' | 'mapName' | 'result' | 'lifeTime' | 'damage' | 'assist' | 'kills' | 'wn8' | 'wnx';

export interface SessionQuery {
  period: SessionPeriod;
  tankKey?: string;
  mapName?: string;
  /** Local calendar day, YYYY-MM-DD. */
  day?: string;
  fromMs?: number;
  sessionStart?: number;
  reportsOnly?: boolean;
  /** Restrict only the battle log to verified early losses of the vehicle. */
  earlyOnly?: boolean;
  sort?: SessionSort;
  ascending?: boolean;
  offset?: number;
  limit?: number;
  /** Keep this battle at the top of a refreshed page when possible. */
  anchorId?: number;
}

export interface TrainingStats {
  battles: number;
  totalDamage: number;
  avgDamage: number;
  avgAssist: number;
  avgKills: number;
  survivalRate: number;
  earlyDeaths: number;
  validLifetime: number;
}

export interface TankComparison {
  key: string;
  name: string;
  recent: TrainingStats;
  baseline: TrainingStats;
}

export interface SessionTank extends Pick<SessionFigures, 'battles' | 'wins' | 'losses' | 'draws' |
  'avgDamage' | 'avgAssist' | 'wnx' | 'wnxRated' | 'wnxFallback'> {
  key: string;
  name: string;
  tankId?: number;
  tier?: number;
  type?: string;
  starts: number;
  lastPlayed: number;
  bestMastery: number;
  wnxEstimated: boolean;
}

export interface SessionReview extends TodaySession {
  /** Random Battles in the selected window, before the tank picker and log pagination. */
  sessionTanks?: SessionTank[];
  /** Full reports only, subject to all selection filters. */
  totalXp: number;
  markedTanks: number;
  /** Applies only to the combined rating. */
  wn8Estimated?: boolean;
  wnxEstimated?: boolean;
  insights?: import('./insights').CoachInsight[];
  form?: import('./insights').FormSignal[];
  expectedAt?: number | null;
  wnxUpdatedAt?: number;
  /** Change in session averages and aggregate ratings from the latest complete battle. */
  lastChange?: { damage: number; assist: number; wn8: number | null; wnx?: number | null };
  /** Selected tank, map and source, including duration. Independent of session boundaries. */
  startedAt: number | null;
  endedAt: number | null;
  /** Count before the optional log-only filter. */
  earlyDeaths?: number;
  /** Number of rows in the selected scope, before log-only filters and pagination. */
  count: number;
  offset: number;
  rows: BattleRecord[];
  /** Up to 30 most recent battles in chronological order. */
  chart: BattleRecord[];
  comparisons: TankComparison[];
}

export interface ReplayFolderInfo {
  players: (DetectedPlayer & { accountId: number; reports: number; pending: number })[];
  errors: number;
  unverified: number;
  unsupported: number;
  lastOnly: boolean;
  files: number;
}

export interface ReplayScanResult {
  added: number;
  skipped: number;
  errors: number;
  errorFiles?: string[];
  pending?: number;
  unverified?: number;
  backfilled: number;
  countersChanged?: boolean;
}

export interface DetectedPlayer {
  playerName: string;
  accountId: number | null;
  region: string;
}

// ---------------------------------------------------------------------------
// Weekly Coach Report
// ---------------------------------------------------------------------------

export interface WeeklyCoachReport {
  summary: string;
  focusTanks: WeeklyTankCall[];
  restTanks: WeeklyTankCall[];
  mapPlaybook: WeeklyMapTip[];
  mapsToAvoid: WeeklyMapFlag[];
  commonMistakes: WeeklyMistake[];
  oneThingToFix: string;
  highlightBattle: WeeklyHighlightBattle | null;
  generatedAt: number;
  model: string;
  periodStartMs: number;
  periodEndMs: number;
}

export interface WeeklyMistake {
  pattern: string;
  evidence: string;
  fix: string;
}

export interface WeeklyTankCall {
  tankKey?: string;
  tankName: string;
  delta: string;
  reason: string;
}

export interface WeeklyMapTip {
  mapName: string;
  winRate: number;
  tip: string;
}

export interface WeeklyMapFlag {
  mapName: string;
  winRate: number;
  reason: string;
}

export interface WeeklyHighlightBattle {
  tankKey?: string;
  arenaId: string;
  tankName: string;
  mapName: string;
  damage: number;
  frags: number;
  result: 'win' | 'loss' | 'draw';
}
