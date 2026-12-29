import type { BattleRecord } from '../../shared/types';
import { diag } from './diagnostics';
import { battleTrace } from './recovery-log';
import { extractVehicleTag } from '../../shared/utils/vehicles';
import { getCachedEncyclopedia } from './repos/api-cache-repo';
import { MINUTE } from '../../shared/utils/time';
import { addTotals, singleBattlePatch, snapshotTotals, sumBattles, validRemainder, type Totals } from './battle-totals';
import { REGION_MATCH } from './review-window';
import { getDb } from './db';
import type { Dossier } from './wot-cache';
import { applyAbandonedBackfill, getBattlesForTankKey, localTankId, type AbandonedBackfillPatch } from './repos/battles-repo';
import { sameCounters, validWgSnapshot, snapshotFromWgAll, tankHistory, type TankStatSnapshot } from './repos/tank-snapshots-repo';
import type { WgTankStat } from './wargaming';
import { safeJsonParse } from './repos/json';

interface SavedDossier { capturedAt: number; counters: string }

function validCount(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function readDossier(saved: SavedDossier, tankId: number, region?: string): Dossier | undefined {
  const row = safeJsonParse<Dossier & { region?: string }>(saved.counters, 'dossier');
  if (!row || row.tankId !== tankId || row.capturedAt !== saved.capturedAt ||
      !Number.isSafeInteger(row.capturedAt) || row.capturedAt <= 0 ||
      !validRemainder(snapshotTotals(row), row.battles) || !validCount(row.xp)) {
    diag('recovery', 'dossier-invalid', 'warn');
    return;
  }
  if (region && row.region !== region) return;
  // Old snapshots can lack these sections. Never subtract a missing value as zero.
  const { combat, timing } = row;
  if (combat != null) {
    const wg = typeof combat === 'object' && 'wgBaseline' in combat && combat.wgBaseline === true;
    if (![combat.shots, combat.hits, combat.pens, combat.damageReceived].every(validCount) ||
        (wg ? combat.damageBlocked !== undefined : !validCount(combat.damageBlocked)) ||
        combat.pens > combat.hits || combat.hits > combat.shots) {
      delete row.combat;
      diag('recovery', 'dossier-combat-invalid', 'warn');
    }
  }
  if (timing != null && (!Number.isSafeInteger(timing.lastBattleAt) || timing.lastBattleAt <= 0 ||
      timing.lastBattleAt > row.capturedAt || !validCount(timing.totalLifeTime) || timing.totalLifeTime > row.battles * 900)) {
    delete row.timing;
    diag('recovery', 'dossier-clock-invalid', 'warn');
  }
  return row;
}

export function saveDossiers(accountId: number, rows: Dossier[], region?: string): number {
  const db = getDb();
  // Enrich an older snapshot only when its original counters and owner still match.
  const insert = db.prepare(`INSERT INTO dossier_snapshots
    (account_id, tank_id, captured_at, counters) VALUES (?, ?, ?, ?)
    ON CONFLICT(account_id, tank_id, captured_at) DO UPDATE SET counters = excluded.counters
    WHERE dossier_snapshots.counters IN (?, ?, ?)`);
  return db.transaction(() => {
    let count = 0;
    for (const row of rows) {
      const { combat, timing, ...original } = row;
      const base = { ...original, region };
      const wg = combat?.damageBlocked != null ? { ...combat, damageBlocked: undefined, wgBaseline: true } : null;
      count += insert.run(accountId, row.tankId, row.capturedAt, JSON.stringify({ ...base, combat, timing }),
        combat || timing ? JSON.stringify(base) : null, wg ? JSON.stringify({ ...base, combat: wg }) : null,
        timing ? JSON.stringify({ ...base, combat }) : null).changes;
    }
    return count;
  })();
}

// Older versions saved only core counters. Restore raw totals from a cached
// WG response only at a matching local checkpoint for this account and region.
export function restoreCombatBaselines(accountId: number, region: string, cached: { tankStats: unknown; updatedAt: number }) {
  if (!Array.isArray(cached.tankStats)) return 0;
  const prior = getDb().prepare(`SELECT captured_at AS capturedAt, counters FROM dossier_snapshots
    WHERE account_id = ? AND tank_id = ? AND captured_at <= ? ORDER BY captured_at DESC LIMIT 1`);
  const updates: Dossier[] = [];
  for (const stat of cached.tankStats as WgTankStat[]) {
    if (stat?.account_id !== accountId || !validWgSnapshot(stat, accountId)) continue;
    const saved = prior.get(accountId, stat.tank_id, cached.updatedAt) as SavedDossier | undefined;
    if (!saved) continue;
    const row = readDossier(saved, stat.tank_id, region);
    if (!row || row.combat ||
        !sameCounters(row, snapshotFromWgAll(cached.updatedAt, stat.all))) continue;
    const { shots, hits, piercings: pens, damage_received: damageReceived } = stat.all;
    if (shots == null || hits == null || pens == null || damageReceived == null ||
        ![shots, hits, pens, damageReceived].every(n => Number.isSafeInteger(n) && n >= 0) ||
        hits > shots || pens > hits) continue;
    updates.push({ ...row, combat: { shots, hits, pens, damageReceived, wgBaseline: true } });
  }
  return saveDossiers(accountId, updates, region);
}

function loadDossiers(accountId: number, tankId: number, region?: string): Dossier[] {
  const rows = getDb().prepare(`SELECT captured_at AS capturedAt, counters FROM dossier_snapshots
    WHERE account_id = ? AND tank_id = ? ORDER BY captured_at`).all(accountId, tankId) as SavedDossier[];
  const snapshots: Dossier[] = [];
  for (const r of rows) {
    const row = readDossier(r, tankId, region);
    if (!row) continue;
    const prior = snapshots.at(-1);
    if (prior?.timing && !row.timing && sameCounters(prior, row)) row.timing = prior.timing;
    if (prior?.combat && (!row.combat || (row.combat.damageBlocked == null && prior.combat.damageBlocked != null))
        && sameCounters(prior, row)) row.combat = prior.combat;
    snapshots.push(row);
  }
  return snapshots;
}

export interface VehicleTiming { lastBattleAt?: number; lifeTime?: number; observedBy?: number }

interface Gap {
  source: 'dossier' | 'wg'; tankId: number; pending: BattleRecord[]; stats: Totals;
  details?: BattleRecord['counterDetails'];
  timing?: VehicleTiming;
}

function vehicleTiming(before: Dossier, after: Dossier, start: number): VehicleTiming | undefined {
  const end = after.timing;
  if (!end) {
    // Older snapshots only recorded when WoT wrote the counters. After
    // leaving early, an unchanged reading can precede the actual result.
    if (before.capturedAt > start && after.capturedAt > before.capturedAt && after.capturedAt <= start + 16 * MINUTE)
      return { observedBy: after.capturedAt };
    return;
  }
  if (end.lastBattleAt <= start || end.lastBattleAt > start + 16 * MINUTE ||
      end.lastBattleAt > after.capturedAt || (before.timing && before.timing.lastBattleAt >= start)) return;
  const life = before.timing ? end.totalLifeTime - before.timing.totalLifeTime : 0;
  const lifeTime = Number.isSafeInteger(life) && life > 0 && life <= 900 &&
    life * 1000 <= end.lastBattleAt - start ? life : undefined;
  return { lastBattleAt: end.lastBattleAt, lifeTime };
}

function counterDetails(before: Dossier, after: Dossier): BattleRecord['counterDetails'] {
  const xp = after.xp - before.xp;
  if (!Number.isSafeInteger(xp) || xp < 0) return;
  if (!before.combat || after.combat?.damageBlocked == null) return { xp };
  const combat = {
    shots: after.combat.shots - before.combat.shots,
    hits: after.combat.hits - before.combat.hits,
    pens: after.combat.pens - before.combat.pens,
    damageReceived: after.combat.damageReceived - before.combat.damageReceived,
  };
  if (!Object.values(combat).every(n => Number.isSafeInteger(n) && n >= 0)
      || combat.pens > combat.hits || combat.hits > combat.shots) return { xp };
  if (before.combat.damageBlocked == null) return { xp, combat: { ...combat, wgBaseline: true } };
  const damageBlocked = after.combat.damageBlocked - before.combat.damageBlocked;
  if (!Number.isSafeInteger(damageBlocked) || damageBlocked < 0) return { xp };
  return { xp, combat: { ...combat, damageBlocked } };
}

// Consider disjoint windows only. A lifetime baseline of zero is valid only
// when we actually have every replay through the first observation.
export function dossierGaps(battles: BattleRecord[], snapshots: Dossier[], reconcile = false, source: Gap['source'] = 'dossier'): Gap[] {
  const random = battles.filter(b => b.bonusType === 1).sort((a, b) => a.playedAt - b.playedAt);
  const gaps: Gap[] = [];
  let previous: Dossier | undefined;
  let cursor = 0;
  for (const current of snapshots) {
    const before = previous;
    previous = current;
    // Returning to the garage can write unchanged totals before the match
    // has ended. Keep that replay available for the next increase.
    if (before && sameCounters(before, current)) continue;
    const start = cursor;
    // A validated clock can prove that a new start is still in progress
    // even if the first observed counters were saved after entering battle.
    const through = current.timing?.lastBattleAt ?? current.capturedAt;
    while (cursor < random.length && random[cursor].playedAt <= through) cursor++;
    const window = random.slice(start, cursor);
    const diff = snapshotTotals(current);
    if (before) addTotals(diff, snapshotTotals(before), -1);
    // A counter can arrive after the next start on this tank. Consuming
    // both starts on the first increase permanently loses the second one.
    // Wait for a complete window instead of assuming the order of finishes.
    if (before && diff.battles > 0 && diff.battles < window.length &&
        current.capturedAt - window.at(-1)!.playedAt <= 16 * MINUTE) {
      cursor = start;
      previous = before;
      continue;
    }
    if (!window.length || diff.battles !== window.length) continue;
    // Recalculate old estimates from independent reports only. A correction
    // elsewhere in this window can change the remainder or invalidate it.
    // A one-game local delta can correct a stale WG estimate. Never subtract
    // an estimate from another provider to manufacture an individual result.
    const isolated = before !== undefined && window.length === 1 && source === 'dossier';
    const revisable = (b: BattleRecord) => reconcile && b.statsEstimated &&
      (b.source === 'dossier' || (isolated && b.source === 'wg'));
    const pending = window.filter(b => b.result === 'incomplete' || revisable(b));
    if (!pending.length || window.some(b => b.statsEstimated && !revisable(b))) continue;
    addTotals(diff, sumBattles(window.filter(b => !revisable(b))), -1);
    if (!validRemainder(diff, pending.length)) continue;
    gaps.push({ source, tankId: current.tankId, pending, stats: diff,
      timing: isolated ? vehicleTiming(before, current, window[0].playedAt) : undefined,
      details: isolated ? counterDetails(before, current) : undefined });
  }
  return gaps;
}

// A partial replay folder can still have a trusted starting point. The game
// writes a local snapshot on entering battle. Require all its counters to
// match the earlier WG observation, and only subtract WG from WG.
function confirmedSingles(battles: BattleRecord[], snapshots: Dossier[], wg: TankStatSnapshot[], tankId: number) {
  const gaps: Gap[] = [];
  let index = 0;
  for (const [i, current] of wg.entries()) {
    const start = index;
    while (index < battles.length && battles[index].playedAt <= current.capturedAt) index++;
    const before = wg[i - 1];
    if (!before || index !== start + 1 || current.battles !== before.battles + 1) continue;
    const battle = battles[start];
    if (battle.result !== 'incomplete') continue;
    const local = snapshots.findLast(s => s.capturedAt < battle.playedAt);
    if (!local || battle.playedAt - local.capturedAt > MINUTE || !sameCounters(local, before)) continue;
    const stats = snapshotTotals(current);
    addTotals(stats, snapshotTotals(before), -1);
    const xp = current.xp - before.xp;
    if (validRemainder(stats, 1) && Number.isSafeInteger(xp) && xp >= 0)
      gaps.push({ source: 'wg', tankId, pending: [battle], stats, details: { xp } });
  }
  return gaps;
}

export function gapsForTank(accountId: number, key: string, fallbackId?: number, reconcile = false, region?: string,
  trace?: { playedAt: number; tankKey: string }) {
  // Most vehicles have no local counters. Avoid materializing their entire
  // history for every session with a pending replay.
  const id = fallbackId ?? localTankId(accountId, key, region);
  if (!id) return [];
  const snapshots = loadDossiers(accountId, id, region);
  if (trace) {
    const before = snapshots.findLast(s => s.capturedAt < trace.playedAt);
    const latest = snapshots.at(-1);
    const count = before && latest ? latest.battles - before.battles : 0;
    diag('recovery', !before ? 'counters-no-baseline' : !count ? 'counters-unchanged'
      : count < 0 ? 'counters-inconsistent' : 'counters-delta', count < 0 ? 'warn' : 'ok',
    { ...battleTrace(trace), count: Math.abs(count), total: snapshots.length, before: !!before,
      after: !!latest && latest.capturedAt >= trace.playedAt });
  }
  const wg = reconcile && !snapshots.length ? [] : tankHistory(accountId, id, region);
  if (!snapshots.length && !wg.length) return [];
  const battles = getBattlesForTankKey(accountId, key, region);
  if (battles.some(b => b.bonusType === 1 && b.tankId && b.tankId !== id)) return [];
  const local = dossierGaps(battles, snapshots, reconcile);
  if (!wg.length || battles.some(b => b.bonusType !== 1)) return local;
  const covered = new Set(local.flatMap(gap => gap.pending.map(b => b.id)));
  if (reconcile) {
    const singles = confirmedSingles(battles, snapshots, wg, id);
    return local.concat(singles.filter(gap => !covered.has(gap.pending[0].id)));
  }
  // A grouped WG total requires complete Random history at both boundaries.
  const aligned = new Map<number, Dossier>();
  let starts = 0;
  for (const snapshot of wg) {
    while (starts < battles.length && battles[starts].playedAt <= snapshot.capturedAt) starts++;
    if (starts === snapshot.battles) aligned.set(starts, { ...snapshot, tankId: id });
  }
  for (const gap of dossierGaps(battles, [...aligned.values()], false, 'wg')) {
    if (gap.pending.length > 1 && gap.pending.every(b => !covered.has(b.id))) {
      local.push(gap);
    }
  }
  return local;
}

// A first local game may have no earlier replay on this tank. Only an
// exact, unique tag in this profile's saved dictionary can fill that gap.
export function localVehicleLookup(accountId: number, region?: string) {
  let dictionary: ReturnType<typeof getCachedEncyclopedia> | undefined;
  return (key: string) => {
    const id = localTankId(accountId, key, region);
    if (id) return id;
    if (dictionary === undefined) dictionary = getCachedEncyclopedia(accountId, region);
    const tag = extractVehicleTag(key);
    const matches = Object.values(dictionary ?? {}).filter(t => t.tag === tag);
    return matches.length === 1 ? matches[0].tank_id : undefined;
  };
}

export function recoverSingleBattles(accountId: number, region?: string, timings?: Map<number, VehicleTiming>): number {
  const db = getDb();
  return db.transaction(() => {
    const candidates = db.prepare(`
      SELECT tank_key AS key, arena_id AS arenaId, source, played_at AS playedAt FROM battles
      WHERE account_id = ? AND ${REGION_MATCH} AND ((bonus_type = 1 AND result = 'incomplete')
        OR source = 'dossier' OR (source = 'wg' AND stats_estimated = 1))
      ORDER BY played_at DESC
    `).all(accountId, region ?? null) as { key: string; arenaId: string; source: string | null; playedAt: number }[];
    const stale = new Set(candidates.filter(b => b.source === 'dossier').map(b => b.arenaId));
    const withdraw = db.prepare(`
      UPDATE battles SET result = 'incomplete', stats_estimated = 0, source = NULL, damage = 0,
        assist = 0, kills = 0, spotted = 0, dropped_capture = 0, xp = 0, survived = 0, local_details = NULL
      WHERE account_id = ? AND arena_id = ? AND source IN ('dossier', 'wg') AND stats_estimated = 1
    `);
    let count = 0;
    const vehicleId = localVehicleLookup(accountId, region);
    const recent = candidates.filter(b => !b.source).slice(0, 5);
    for (const key of new Set(candidates.map(b => b.key))) {
      const current = recent.find(b => b.key === key);
      const trace = current && { playedAt: current.playedAt, tankKey: key };
      const id = vehicleId(key);
      if (!id) {
        if (trace) diag('recovery', 'tank-unmatched', 'skip', battleTrace(trace));
        continue;
      }
      for (const { pending, stats, tankId, source, details, timing } of gapsForTank(accountId, key, id, true, region, trace)) {
        if (pending.length !== 1) {
          if (trace) diag('recovery', 'counters-ambiguous', 'skip', { ...battleTrace(trace), count: pending.length });
          continue;
        }
        const battle = pending[0];
        if (timing) timings?.set(battle.id, timing);
        // Dossier XP excludes bonuses included in personal results.
        const patch = singleBattlePatch(stats, source === 'wg' && details ? details.xp : 0);
        if (stale.delete(battle.arenaId) || battle.source === 'wg') {
          if (source === battle.source &&
              (Object.keys(patch) as (keyof AbandonedBackfillPatch)[]).every(k => battle[k] === patch[k])) continue;
          withdraw.run(accountId, battle.arenaId);
        }
        applyAbandonedBackfill(accountId, battle.arenaId, patch, source, tankId);
        if (count < 5) diag('recovery', 'saved-' + source, 'ok', battleTrace(battle));
        count++;
      }
    }
    // Missing or contradictory counters leave the battle visibly pending.
    if (stale.size) diag('recovery', 'counters-withdrawn', 'warn', { count: stale.size });
    for (const arenaId of stale) {
      withdraw.run(accountId, arenaId);
      count++;
    }
    return count;
  })();
}
