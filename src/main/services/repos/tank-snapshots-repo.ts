/**
 * Tank stat snapshots repository: timestamped cumulative per-tank WG API
 * stats, used solely to reconstruct real stats for abandoned battles by
 * diffing two consecutive snapshots (see abandoned-backfill.ts).
 */
import { diag } from '../diagnostics';
import { getDb } from '../db';
import type { WgTankStat } from '../wargaming';

export interface TankStatSnapshot {
  capturedAt: number;
  battles: number;
  wins: number;
  losses: number;
  draws: number;
  survivedBattles: number;
  damageDealt: number;
  frags: number;
  spotted: number;
  droppedCapturePoints: number;
  xp: number;
  assistedDamage: number;
}

// Legacy snapshots without a region remain on disk. They are not a
// verified baseline for a new difference on a region-scoped profile.
const SNAPSHOT_REGION = '(? IS NULL OR region = ?)';

const SNAPSHOT_SELECT = `
  captured_at as capturedAt, battles, wins, losses, draws,
  survived_battles as survivedBattles, damage_dealt as damageDealt,
  frags, spotted, dropped_capture_points as droppedCapturePoints,
  xp, assisted_damage as assistedDamage
`;

/** Newest observation at each count wins if WG corrects a counter. */
export function tankHistory(accountId: number, tankId: number, region?: string): TankStatSnapshot[] {
  return getDb().prepare(`SELECT ${SNAPSHOT_SELECT} FROM tank_stat_snapshots
    WHERE account_id = ? AND tank_id = ? AND ${SNAPSHOT_REGION} ORDER BY captured_at, id`
  ).all(accountId, tankId, region ?? null, region ?? null) as TankStatSnapshot[];
}

/** Returns the most recently stored snapshot strictly before `beforeMs`, or null if none exists yet. */
export function getPreviousSnapshot(accountId: number, tankId: number, beforeMs: number, region?: string): TankStatSnapshot | null {
  const row = getDb().prepare(`
    SELECT ${SNAPSHOT_SELECT}
    FROM tank_stat_snapshots
    WHERE account_id = ? AND ${SNAPSHOT_REGION} AND tank_id = ? AND captured_at < ?
    ORDER BY captured_at DESC, id DESC LIMIT 1
  `).get(accountId, region ?? null, region ?? null, tankId, beforeMs) as TankStatSnapshot | undefined;
  return row ?? null;
}

/**
 * Returns the latest snapshot with an exact cumulative battle count, strictly
 * before `beforeMs`. Used to find the pre-battle baseline even when many
 * identical post-battle snapshots were recorded since.
 */
export function getSnapshotWithBattleCount(
  accountId: number,
  tankId: number,
  battleCount: number,
  beforeMs: number,
  region?: string,
): TankStatSnapshot | null {
  const row = getDb().prepare(`
    SELECT ${SNAPSHOT_SELECT}
    FROM tank_stat_snapshots
    WHERE account_id = ? AND ${SNAPSHOT_REGION} AND tank_id = ? AND captured_at < ? AND battles = ?
    ORDER BY captured_at DESC, id DESC LIMIT 1
  `).get(accountId, region ?? null, region ?? null, tankId, beforeMs, battleCount) as TankStatSnapshot | undefined;
  return row ?? null;
}

/**
 * Picks the best "before" snapshot for abandoned-battle delta resolution.
 * Prefers the latest row exactly one battle behind `curr`; falls back to the
 * chronologically previous snapshot (which may still be tied on battle count).
 */
export function findBaselineSnapshot(
  accountId: number,
  tankId: number,
  curr: TankStatSnapshot,
  beforeMs: number,
  region?: string,
): TankStatSnapshot | null {
  if (curr.battles > 0) {
    const oneBehind = getSnapshotWithBattleCount(accountId, tankId, curr.battles - 1, beforeMs, region);
    if (oneBehind) return oneBehind;
  }
  return getPreviousSnapshot(accountId, tankId, beforeMs, region);
}

export function saveSnapshot(accountId: number, tankId: number, snapshot: TankStatSnapshot, region?: string): void {
  getDb().prepare(`
    INSERT INTO tank_stat_snapshots
      (account_id, region, tank_id, captured_at, battles, wins, losses, draws,
       survived_battles, damage_dealt, frags, spotted, dropped_capture_points, xp, assisted_damage)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    accountId, region ?? null, tankId, snapshot.capturedAt, snapshot.battles, snapshot.wins, snapshot.losses, snapshot.draws,
    snapshot.survivedBattles, snapshot.damageDealt, snapshot.frags, snapshot.spotted,
    snapshot.droppedCapturePoints, snapshot.xp, snapshot.assistedDamage,
  );
}

// A missing counter cannot participate in subtraction. In particular, a
// rounded average or a missing assistance field is not a measured zero.
export function validWgSnapshot(stat: WgTankStat, accountId: number) {
  const all = stat?.all;
  if (!all || (stat.account_id != null && stat.account_id !== accountId)
      || !Number.isSafeInteger(stat.tank_id) || stat.tank_id <= 0) return false;
  const counters = [all.battles, all.wins, all.losses, all.draws, all.survived_battles,
    all.damage_dealt, all.frags, all.spotted, all.dropped_capture_points, all.xp,
    all.radio_assisted_damage, all.track_assisted_damage];
  return counters.every(n => n != null && Number.isSafeInteger(n) && n >= 0)
    && all.wins + all.losses! + all.draws! === all.battles && all.survived_battles <= all.battles;
}

export function snapshotFromWgAll(capturedAt: number, all: WgTankStat['all']): TankStatSnapshot {
  return {
    capturedAt,
    battles: all.battles,
    wins: all.wins,
    losses: all.losses!,
    draws: all.draws!,
    survivedBattles: all.survived_battles,
    damageDealt: all.damage_dealt,
    frags: all.frags,
    spotted: all.spotted,
    droppedCapturePoints: all.dropped_capture_points,
    xp: all.xp,
    assistedDamage: all.radio_assisted_damage! + all.track_assisted_damage!,
  };
}

export function sameCounters(prev: TankStatSnapshot, snapshot: TankStatSnapshot): boolean {
  return prev.battles === snapshot.battles
    && prev.wins === snapshot.wins
    && prev.losses === snapshot.losses
    && prev.draws === snapshot.draws
    && prev.survivedBattles === snapshot.survivedBattles
    && prev.droppedCapturePoints === snapshot.droppedCapturePoints
    && prev.damageDealt === snapshot.damageDealt
    && prev.frags === snapshot.frags
    && prev.spotted === snapshot.spotted
    && prev.xp === snapshot.xp
    && prev.assistedDamage === snapshot.assistedDamage;
}

/** Skips insert when the latest snapshot already has identical cumulative stats. */
export function saveSnapshotIfDistinct(accountId: number, tankId: number, snapshot: TankStatSnapshot, region?: string): boolean {
  const prev = getPreviousSnapshot(accountId, tankId, snapshot.capturedAt, region);
  if (prev && sameCounters(prev, snapshot)) return false;
  saveSnapshot(accountId, tankId, snapshot, region);
  return true;
}

/** Records one snapshot per tank from a WG `tanks/stats/` response. */
export function recordTankStatSnapshots(
  accountId: number,
  tankStats: WgTankStat[],
  capturedAt: number,
  region?: string,
): void {
  let invalid = 0, saved = 0;
  for (const stat of tankStats) {
    if (!validWgSnapshot(stat, accountId)) { invalid++; continue; }
    if (stat.all.battles > 0 &&
        saveSnapshotIfDistinct(accountId, stat.tank_id, snapshotFromWgAll(capturedAt, stat.all), region)) saved++;
  }
  diag('recovery', 'wg-checkpoints', invalid ? 'warn' : 'detail', { invalid, saved, total: tankStats.length });
}
