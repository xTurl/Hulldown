/**
 * Cache facade: single import point for the persistence layer.
 *
 * Implementation is split by concern:
 * - repos/api-cache-repo.ts   — cached WG API responses + archived reports
 * - repos/battles-repo.ts     — parsed battle CRUD + scan state
 * - repos/snapshots-repo.ts   — progress snapshot history
 * - battle-analytics.ts       — aggregate read-only queries over battles
 */
import { getDb } from './db';
import * as battlesRepo from './repos/battles-repo';

export { closeDb } from './db';

export {
  getTankDetails, saveTankDetails,
  getPlayerInfo, savePlayerInfo, clearPlayerInfoCache,
  getCachedEncyclopedia, getWgDataCache, saveWgDataCache, clearWgDataCache, getExpectedValues, saveExpectedValues,
  getStats, clearDownloadedStats,
  getBattleDebrief,
  getWeeklyReport, listWeeklyReports,
} from './repos/api-cache-repo';

export {
  getKnownArenaIds, invalidateKnownArenaIds, insertBattles,
  getBattleByArenaId, getBattles, getBattlesCount, getBattlesInWindow,
  cleanupPartialBattles, getPartialBattles, resolvePartialBattle,
  getLastScanTime, setLastScanTime,
  getUnresolvedAbandonedBattles,
} from './repos/battles-repo';

export {
  getProgressSnapshots, getLastProgressSnapshot, saveProgressSnapshot,
  backfillMissingWnx,
} from './repos/snapshots-repo';

export {
  getRecentBattlesByTank, getReplayMapStats, getReplayTankStats,
  getEconomyByDay, getReplayTankContext,
} from './battle-analytics';

export type { RecentTankGroup, ReplayTankContext } from './battle-analytics';

// Re-export for main-process consumers; canonical definitions live in shared/types
export type {
  ReplayMapStat, ReplayTankStat, EconomyDay, SessionSummary, TodaySession,
} from '../../shared/types';

/** Removes all battles and archived reports for one account (user-initiated reset). */
export function clearBattles(accountId: number): void {
  const db = getDb();
  db.transaction(() => {
    battlesRepo.deleteBattlesForAccount(accountId);
    db.prepare('DELETE FROM battle_debriefs WHERE account_id = ?').run(accountId);
    db.prepare('DELETE FROM weekly_reports WHERE account_id = ?').run(accountId);
    db.prepare('DELETE FROM tank_stat_snapshots WHERE account_id = ?').run(accountId);
    db.prepare('DELETE FROM dossier_snapshots WHERE account_id = ?').run(accountId);
    db.prepare('DELETE FROM scan_state WHERE account_id = ?').run(accountId);
  })();
}
