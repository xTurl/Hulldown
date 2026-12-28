/**
 * Progress snapshots repository: per-account daily WN8/WNX/WR history
 * captured whenever fresh player info shows new battles.
 */
import type { ProgressSnapshot } from '../../../shared/types';
import { REGION_MATCH } from '../review-window';
import { getDb } from '../db';

const SNAPSHOT_SELECT = `
  id, taken_at as takenAt, battles, wn8, tomato_wnx AS wnx, wnx_rated_battles AS wnxRatedBattles, wn8_rated_battles as wn8RatedBattles, win_rate as winRate,
  raw_wins as rawWins, raw_damage as rawDamage, raw_frags as rawFrags,
  raw_survived as rawSurvived, raw_xp as rawXp,
  raw_spotted as rawSpotted, raw_dropped_cp as rawDroppedCp
`;

export function getProgressSnapshots(accountId: number, region?: string): ProgressSnapshot[] {
  return getDb()
    .prepare(`SELECT ${SNAPSHOT_SELECT} FROM progress_snapshots WHERE account_id = ? AND ${REGION_MATCH} ORDER BY taken_at ASC`)
    .all(accountId, region ?? null) as ProgressSnapshot[];
}

export function getLastProgressSnapshot(accountId: number, region?: string): ProgressSnapshot | null {
  const row = getDb()
    .prepare(`SELECT ${SNAPSHOT_SELECT} FROM progress_snapshots WHERE account_id = ? AND ${REGION_MATCH} ORDER BY taken_at DESC LIMIT 1`)
    .get(accountId, region ?? null) as ProgressSnapshot | undefined;
  return row ?? null;
}

export function saveProgressSnapshot(snapshot: Omit<ProgressSnapshot, 'id'> & { accountId: number; region?: string }): void {
  getDb()
    .prepare(`
      INSERT INTO progress_snapshots
        (account_id, region, taken_at, battles, wn8, tomato_wnx, wnx_rated_battles, wn8_rated_battles, win_rate,
         raw_wins, raw_damage, raw_frags, raw_survived, raw_xp, raw_spotted, raw_dropped_cp)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      snapshot.accountId, snapshot.region ?? null, snapshot.takenAt, snapshot.battles, snapshot.wn8, snapshot.wnx, snapshot.wnxRatedBattles ?? null, snapshot.wn8RatedBattles ?? null, snapshot.winRate,
      snapshot.rawWins, snapshot.rawDamage, snapshot.rawFrags,
      snapshot.rawSurvived, snapshot.rawXp, snapshot.rawSpotted, snapshot.rawDroppedCp,
    );
}
