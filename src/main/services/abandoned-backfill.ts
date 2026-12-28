/**
 * Reconstructs stats for battles the player left before the replay's block1
 * (final result) was written — normally shown as blank/zero "abandoned" rows.
 *
 * WG's server finalizes a battle for every participant regardless of whether
 * their client stayed connected, so the account's cumulative per-tank stats
 * (`tanks/stats/`) already include that battle's contribution. By snapshotting
 * those cumulative stats over time and diffing two consecutive snapshots, we
 * can estimate damage/frags/spotted/xp/result of a single battle —
 * as long as it's the *only* unresolved battle on that tank in the window.
 *
 * The WG snapshots contain core battle-list stats. Extra combat counters
 * come from paired local dossiers. Credits and times require a full report.
 */
import { battleTrace } from './recovery-log';
import { diag } from './diagnostics';
import { MINUTE } from '../../shared/utils/time';
import { addTotals, singleBattlePatch, snapshotTotals, sumBattles, validRemainder } from './battle-totals';
import * as wgService from './wargaming';
import * as wgData from './wg-data';
import * as cacheService from './cache';
import * as battlesRepo from './repos/battles-repo';
import type { AbandonedBackfillPatch } from './repos/battles-repo';
import * as tankSnapshotsRepo from './repos/tank-snapshots-repo';
import type { TankStatSnapshot } from './repos/tank-snapshots-repo';
import type { AppConfig, BattleRecord } from '../../shared/types';

// The lifetime fallback uses the same calculation with a zero baseline.
function singleRemainder(curr: TankStatSnapshot, rows: BattleRecord[], prev?: TankStatSnapshot): AbandonedBackfillPatch | null {
  const remaining = snapshotTotals(curr);
  if (prev) addTotals(remaining, snapshotTotals(prev), -1);
  if (remaining.battles !== rows.length) return null;

  const known = rows.filter(b => b.result !== 'incomplete');
  if (known.length + 1 !== rows.length || known.some(b => b.statsEstimated)) return null;
  addTotals(remaining, sumBattles(known), -1);
  const xp = curr.xp - (prev ? prev.xp : 0) - known.reduce((sum, b) => sum + b.xp, 0);
  if (!Number.isSafeInteger(xp) || xp < 0 || !validRemainder(remaining, 1)) return null;
  return singleBattlePatch(remaining, xp);
}

/**
 * Pure delta-resolution logic (no I/O) — kept separate so it can be unit
 * tested without a database or network mocks.
 *
 * Returns null whenever the window can't be trusted: no unresolved battle,
 * more than one unresolved battle (can't tell them apart), a battle count
 * mismatch (a battle happened outside the replay folder / scan gap), or a
 * negative remainder (stat reset, tank sold and rebought, snapshot drift).
 */
export function resolveAbandonedDelta(
  prev: TankStatSnapshot,
  curr: TankStatSnapshot,
  battlesInWindow: BattleRecord[],
): AbandonedBackfillPatch | null {
  return singleRemainder(curr, battlesInWindow, prev);
}

/**
 * Fallback when snapshot deltas are unavailable (e.g. the first WG snapshot was
 * taken after the abandoned battle already landed in cumulative stats). Works when
 * our replay DB has every WG battle on the tank except the one still incomplete:
 * WG lifetime totals minus the sum of known complete rows = abandoned battle stats.
 */
export function resolveFromLifetimeRemainder(
  wg: TankStatSnapshot,
  dbBattles: BattleRecord[],
): AbandonedBackfillPatch | null {
  return singleRemainder(wg, dbBattles);
}

/**
 * Uses the last cached WG tank-stats blob as a pre-battle baseline when no
 * dedicated snapshot exists yet (e.g. the player opened the app before the battle).
 */
export function prevFromWgDataCache(
  accountId: number,
  tankId: number,
  beforeMs: number,
  region?: string,
): TankStatSnapshot | null {
  const cache = cacheService.getWgDataCache(accountId, region);
  if (!cache || cache.updatedAt >= beforeMs || !Array.isArray(cache.tankStats)) return null;

  const stat = (cache.tankStats as wgService.WgTankStat[]).find(t => t?.tank_id === tankId);
  if (!stat || !tankSnapshotsRepo.validWgSnapshot(stat, accountId)) return null;

  return tankSnapshotsRepo.snapshotFromWgAll(cache.updatedAt, stat.all);
}

function usesWgCounters(battle: BattleRecord) {
  return battle.bonusType === 1 && (battle.vehicleCount ?? 1) === 1;
}

// When several games are missing, only a baseline that accounts for every
// earlier start can separate an older group from a newly completed game.
export function resolveTankGap(rows: BattleRecord[], curr: TankStatSnapshot, prev?: TankStatSnapshot | null) {
  const unknown = rows.filter(b => b.result === 'incomplete');
  if (!unknown.length || rows.some(b => b.playedAt > curr.capturedAt)) return null;
  if (prev && prev.capturedAt < curr.capturedAt) {
    const aligned = rows.length === curr.battles &&
      rows.filter(b => b.playedAt <= prev.capturedAt).length === prev.battles;
    const window = rows.filter(b => b.playedAt > prev.capturedAt ||
      (unknown.length === 1 && b.result === 'incomplete'));
    // A checkpoint after the start may still show the previous total while
    // this match is running. It can't isolate a later game in the same tank.
    const only = unknown.length === 1 && (unknown[0].playedAt > prev.capturedAt ||
      (prev.capturedAt - unknown[0].playedAt <= 16 * MINUTE &&
        !rows.some(b => b !== unknown[0] && b.playedAt >= unknown[0].playedAt)));
    // A checkpoint taken while an earlier match was still running cannot
    // already contain that match. Its increase may be the previous result.
    const overlaps = rows.some(b => b.result !== 'incomplete' && b.playedAt <= prev.capturedAt &&
      b.playedAt + b.duration * 1000 > prev.capturedAt);
    if (!overlaps && ((aligned && unknown.length > 1) || only)) {
      const patch = resolveAbandonedDelta(prev, curr, window);
      const target = window.find(b => b.result === 'incomplete');
      if (patch && target) return { arenaId: target.arenaId, patch };
    }
  }
  const patch = resolveFromLifetimeRemainder(curr, rows);
  return patch ? { arenaId: unknown[0].arenaId, patch } : null;
}

/**
 * Fetches fresh cumulative stats for the given tanks, stores a snapshot, and
 * tries to resolve any still-abandoned battle bracketed by the previous
 * snapshot and this one. New counters also invalidate grouped session totals.
 */
export async function backfillAbandonedBattles(config: AppConfig, tankIds: number[]) {
  const result = { resolved: 0, countersChanged: false };
  if (tankIds.length === 0) return result;

  const { accountId, region } = config;
  const verify = wgData.beginWgRead(accountId, region);
  const started = Date.now();
  const stats: wgService.WgTankStat[] = [];
  try {
    // Limit tank_id independently of how many historical gaps were found.
    for (let i = 0; i < tankIds.length; i += 100) {
      const rows = await wgService.getPlayerTankStats(accountId, wgData.WG_API_KEY, region, tankIds.slice(i, i + 100));
      verify();
      stats.push(...rows);
    }
  } catch {
    try { verify(); }
    catch { diag('recovery', 'wg-stale', 'cancel'); return result; }
    diag('recovery', 'wg-unavailable', 'warn', { durationMs: Date.now() - started, total: tankIds.length });
    return result;
  }

  const now = Date.now();
  const unresolved = battlesRepo.getUnresolvedAbandonedBattles(accountId, region);
  diag('recovery', 'wg-observation', stats.length ? 'ok' : 'empty',
    { count: stats.length, total: tankIds.length, durationMs: now - started });
  let invalid = 0;
  for (const [index, stat] of stats.entries()) {
    if (!tankSnapshotsRepo.validWgSnapshot(stat, accountId) || !tankIds.includes(stat.tank_id)) {
      invalid++;
      continue;
    }
    const tankId = stat.tank_id;
    const curr = tankSnapshotsRepo.snapshotFromWgAll(now, stat.all);
    const matches = unresolved.filter(b => (b.tankId ?? wgData.resolveTankId(b.tankKey, b.tankName)) === tankId);
    const key = matches[0]?.tankKey;
    if (key && matches.every(b => b.tankKey === key)) {
      const rows = battlesRepo.getBattlesForTankKey(accountId, key, region).filter(usesWgCounters);
      const start = matches.reduce((first, b) => Math.min(first, b.playedAt), Infinity);
      const prev = tankSnapshotsRepo.findBaselineSnapshot(accountId, tankId, curr, now, region)
        ?? prevFromWgDataCache(accountId, tankId, start, region);
      if (rows.every(b => !b.tankId || b.tankId === tankId)) {
        let gap = resolveTankGap(rows, curr, prev);
        // A second game can already have landed by the next poll. If its
        // full result is known, subtract it from a wider verified interval.
        if (!gap && prev && prev.capturedAt >= start) {
          const earlier = tankSnapshotsRepo.getPreviousSnapshot(accountId, tankId, start, region);
          if (earlier) gap = resolveTankGap(rows, curr, earlier);
        }
        const target = gap && matches.find(b => b.arenaId === gap.arenaId);
        // A poll can return the same total that was already known before
        // this replay. Never assign that earlier battle's delta again.
        const known = target && tankSnapshotsRepo.getPreviousSnapshot(accountId, tankId, target.playedAt + 1, region);
        if (gap && target && (!known || known.battles < curr.battles)) {
          battlesRepo.applyAbandonedBackfill(accountId, gap.arenaId, gap.patch, 'wg', tankId);
          if (result.resolved < 5) diag('recovery', 'saved-wg', 'ok', battleTrace(target));
          result.resolved++;
        } else if (index < 5) {
          const baseline = known ?? prev;
          const count = baseline ? curr.battles - baseline.battles : 0;
          const code = !baseline ? 'counters-no-baseline' : count === 0 ? 'counters-unchanged'
            : count < 0 ? 'counters-inconsistent' : 'counters-ambiguous';
          diag('recovery', code, count < 0 ? 'warn' : 'retry', {
            ...battleTrace(matches[0]), count: Math.abs(count), total: matches.length, baseline: !!baseline,
          });
        }
      } else diag('recovery', 'tank-inconsistent', 'warn');
    } else if (matches.length) diag('recovery', 'tank-ambiguous', 'skip', { count: matches.length });
    if (tankSnapshotsRepo.saveSnapshotIfDistinct(accountId, tankId, curr, region)) result.countersChanged = true;
  }
  if (invalid) diag('recovery', 'wg-invalid-counters', 'warn', { count: invalid });
  return result;
}
