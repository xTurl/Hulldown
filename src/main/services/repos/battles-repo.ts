/**
 * Battles repository: CRUD for the parsed-replay battle database and
 * the per-account replay scan state. Pure persistence — analytical
 * aggregations live in battle-analytics.ts.
 */
import type { BattleRecord, LocalBattleDetails, SessionQuery, SessionSort } from '../../../shared/types';
import type { LocalReport } from '../wot-cache';
import { getDb } from '../db';
import { diag } from '../diagnostics';
import { safeJsonParse } from './json';
import { evidenceSchema, type ReplayEvidence } from '../replay-evidence';
import { EARLY_DEATH, EXACT, REGION_MATCH, VALID_LIFETIME, matchWindow, type ReviewWindow } from '../review-window';

const BATTLE_SELECT = `
  id, account_id as accountId, arena_id as arenaId, played_at as playedAt, updated_at as updatedAt,
  tank_key as tankKey, tank_name as tankName, map_name as mapName,
  battle_type as battleType, result, damage, assist, stun_assist AS stunAssist, kills, shots, hits, pens,
  spotted, xp, credits, survived, duration, dropped_capture as droppedCapture,
  damage_received as damageReceived, damage_blocked as damageBlocked,
  repair_cost as repairCost, net_credits as netCredits, ammo_cost AS ammoCost, consumable_cost AS consumableCost,
  mark_of_mastery as markOfMastery, marks_on_gun as marksOnGun,
  life_time as lifeTime, achievements, abandoned, stats_estimated as statsEstimated,
  tank_id as tankId, bonus_type as bonusType, source, vehicle_count as vehicleCount, local_details as localDetails
`;

function localDetails(json: string): LocalBattleDetails | undefined {
  const raw = safeJsonParse<LocalBattleDetails>(json, 'local-details');
  const details: LocalBattleDetails = {};
  const seconds = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 900;
  if (seconds(raw?.lifeTime)) {
    details.lifeTime = raw.lifeTime;
    if (raw.lifeSource === 'log' || raw.lifeSource === 'dossier') details.lifeSource = raw.lifeSource;
  }
  if (seconds(raw?.duration) && raw.duration >= (details.lifeTime ?? 0)) details.duration = raw.duration;
  else if (seconds(raw?.durationLimit) && raw.durationLimit > (details.lifeTime ?? 0)) details.durationLimit = raw.durationLimit;
  if (raw?.credits != null && raw.netCredits != null && Number.isSafeInteger(raw.credits) &&
      Number.isSafeInteger(raw.netCredits) && raw.credits >= 0 && raw.netCredits <= raw.credits) {
    details.credits = raw.credits;
    details.netCredits = raw.netCredits;
  }
  const fields = Object.keys(details).length;
  if (!raw || fields !== Object.keys(raw).length) diag('data', 'local-details-invalid', 'warn');
  return fields ? details : undefined;
}

function readAchievements(json: unknown): number[] {
  const raw = typeof json === 'string' ? safeJsonParse<unknown>(json, 'achievements') : null;
  const ids = Array.isArray(raw) ? raw.filter(n => Number.isSafeInteger(n) && n >= 0) : [];
  if (!Array.isArray(raw) || ids.length !== raw.length) diag('data', 'achievements-invalid', 'warn');
  return ids;
}

function mapBattle(r: Record<string, unknown>): BattleRecord {
  return {
    ...r,
    survived: r.survived === 1,
    abandoned: r.abandoned === 1,
    statsEstimated: r.statsEstimated === 1,
    localDetails: typeof r.localDetails === 'string' && (r.result === 'incomplete' || r.statsEstimated === 1)
      ? localDetails(r.localDetails) : undefined,
    achievements: readAchievements(r.achievements),
  } as BattleRecord;
}

// The scanner deduplicates within each pass so corrections can revisit stored IDs.
// Keep this optional per-account index in sync only when a caller has loaded it.
const knownArenaIdsCache = new Map<number, Set<string>>();

export function getKnownArenaIds(accountId: number): Set<string> {
  const cached = knownArenaIdsCache.get(accountId);
  if (cached) return cached;
  const rows = getDb()
    .prepare('SELECT arena_id FROM battles WHERE account_id = ?')
    .all(accountId) as { arena_id: string }[];
  const set = new Set(rows.map(r => r.arena_id));
  knownArenaIdsCache.set(accountId, set);
  return set;
}

/** Force a full DB reload for an account on the next getKnownArenaIds call. */
export function invalidateKnownArenaIds(accountId: number): void {
  knownArenaIdsCache.delete(accountId);
}

/** Drop all cached sets when switching databases. */
export function clearKnownArenaIdsCache(): void {
  knownArenaIdsCache.clear();
}

type ImportedBattle = BattleRecord & { region?: string; replayEvidence?: ReplayEvidence };

/** Number of rows added or corrected. The scanner separately counts new battles. */
export function insertBattles(battles: ImportedBattle[], onStored?: (battle: ImportedBattle) => void): number {
  const stored: ImportedBattle[] = [];
  let changed = 0;
  const additions: [Set<string>, string][] = [];
  // Adding details to an unchanged result must not fire the score correction
  // trigger, change the arena ID or invalidate a completed drill.
  const attachCosts = getDb().prepare(`
    UPDATE battles SET ammo_cost = ?, consumable_cost = ?
    WHERE account_id = ? AND arena_id = ? AND played_at = ? AND tank_key = ? AND map_name = ?
      AND ${REGION_MATCH} AND ${EXACT} AND credits = ? AND repair_cost = ? AND net_credits = ?
      AND (ammo_cost IS NOT ? OR consumable_cost IS NOT ?)
  `);
  const attachStun = getDb().prepare(`
    UPDATE battles SET stun_assist = ?
    WHERE account_id = ? AND arena_id = ? AND played_at = ? AND tank_key = ? AND map_name = ?
      AND ${REGION_MATCH} AND source = 'replay' AND bonus_type = 1 AND ${EXACT}
      AND stun_assist IS NOT ?
  `);
  const attach = getDb().prepare(`
    UPDATE battles SET replay_evidence = ?
    WHERE account_id = ? AND arena_id = ? AND played_at = ? AND tank_key = ? AND map_name = ?
      AND ${REGION_MATCH} AND source = 'replay' AND bonus_type = 1 AND ${EXACT}
      AND replay_evidence IS NOT ?
  `);
  const enrich = getDb().prepare(`
    UPDATE battles SET tank_id = COALESCE(tank_id, ?), bonus_type = COALESCE(?, bonus_type),
      region = COALESCE(region, ?)
    WHERE account_id = ? AND arena_id = ? AND played_at = ? AND tank_key = ? AND map_name = ?
      AND ${REGION_MATCH}
      AND ((bonus_type IS NULL AND ? IS NOT NULL) OR (region IS NULL AND ? IS NOT NULL)
        OR ((result = 'incomplete' OR source = 'dossier') AND bonus_type != ?))
  `);
  // Legacy versions rounded 64-bit arena IDs through Number. Keep existing
  // references (including AI reports) when re-indexing the same replay.
  const legacy = getDb().prepare(`
    SELECT arena_id FROM battles WHERE account_id = ? AND arena_id = ? AND played_at = ? AND tank_key = ? AND ${REGION_MATCH}
  `);
  // Match legacy filename IDs and setups that now supply a missing mode.
  // Keep the original row and arena ID when enriching a pending result.
  const duplicate = getDb().prepare(`
    SELECT arena_id AS arenaId FROM battles WHERE account_id = ? AND played_at = ? AND tank_key = ?
      AND ${REGION_MATCH}
      AND map_name = ? AND battle_type = ? AND (bonus_type IS NULL OR ? IS NULL OR bonus_type = ?)
      AND arena_id != ?
  `);
  // Only an actual result block for the same start, map and vehicle can correct
  // a scored row. Keep the primary key, archives and any known vehicle ID.
  const fields = [
    'result', 'damage', 'assist', 'kills', 'shots', 'hits', 'pens', 'spotted', 'xp', 'credits',
    'survived', 'duration', 'dropped_capture', 'damage_received', 'damage_blocked', 'repair_cost',
    'net_credits', 'mark_of_mastery', 'marks_on_gun', 'life_time', 'achievements', 'abandoned',
    'stats_estimated', 'source', 'vehicle_count', 'battle_type', 'tank_name',
  ];
  const stmt = getDb().prepare(`
    INSERT OR IGNORE INTO battles
      (account_id, arena_id, played_at, tank_key, tank_name, map_name, battle_type,
       result, damage, assist, kills, shots, hits, pens, spotted, xp, credits,
       survived, duration, dropped_capture, damage_received, damage_blocked,
       repair_cost, net_credits, mark_of_mastery, marks_on_gun, life_time, achievements,
       abandoned, stats_estimated, tank_id, bonus_type, source, region, vehicle_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, arena_id) DO UPDATE SET
      local_details = NULL, replay_evidence = NULL, stun_assist = NULL,
      ammo_cost = NULL, consumable_cost = NULL,
      ${fields.map(f => `${f} = excluded.${f}`).join(', ')},
      tank_id = CASE WHEN excluded.vehicle_count > 1 THEN NULL ELSE COALESCE(excluded.tank_id, battles.tank_id) END,
      region = COALESCE(battles.region, excluded.region),
      bonus_type = COALESCE(excluded.bonus_type, battles.bonus_type)
    WHERE excluded.source = 'replay' AND excluded.result != 'incomplete'
      AND excluded.stats_estimated = 0 AND excluded.played_at = battles.played_at
      AND excluded.tank_key = battles.tank_key AND excluded.map_name = battles.map_name
      AND (battles.region IS NULL OR excluded.region IS NULL OR battles.region = excluded.region)
      AND (${fields.map(f => `battles.${f} IS NOT excluded.${f}`).join(' OR ')}
        OR (excluded.tank_id IS NOT NULL AND battles.tank_id IS NOT excluded.tank_id)
        OR (excluded.bonus_type IS NOT NULL AND battles.bonus_type IS NOT excluded.bonus_type))
  `);
  const insertMany = getDb().transaction((rows: ImportedBattle[]) => {
    for (const b of rows) {
      const region = b.region ?? null;
      const bonus = b.bonusType ?? null;
      let arena = b.arenaId;
      if (b.result === 'incomplete') {
        const copy = duplicate.get(b.accountId, b.playedAt, b.tankKey, region, b.mapName,
          b.battleType, bonus, bonus, arena) as { arenaId: string } | undefined;
        if (copy && !copy.arenaId.startsWith('partial_')) continue;
        if (copy) arena = copy.arenaId;
      } else if (/^\d+$/.test(arena)) {
        const rounded = String(Number(arena));
        if (rounded !== arena && legacy.get(b.accountId, rounded, b.playedAt, b.tankKey, region)) arena = rounded;
      }
      const change = stmt.run(
        b.accountId, arena, b.playedAt, b.tankKey, b.tankName, b.mapName, b.battleType,
        b.result, b.damage, b.assist, b.kills, b.shots, b.hits, b.pens, b.spotted,
        b.xp, b.credits, b.survived ? 1 : 0, b.duration, b.droppedCapture ?? 0,
        b.damageReceived ?? 0, b.damageBlocked ?? 0, b.repairCost ?? 0, b.netCredits ?? 0,
        b.markOfMastery ?? 0, b.marksOnGun ?? 0, b.lifeTime ?? 0,
        JSON.stringify(b.achievements ?? []),
        b.abandoned ? 1 : 0, b.statsEstimated ? 1 : 0,
        b.tankId ?? null, bonus, b.source ?? null, region, b.vehicleCount ?? 1,
      );
      let touched = !!change.changes;
      if (change.changes) {
        if (onStored) stored.push(b);
        const cached = knownArenaIdsCache.get(b.accountId);
        if (cached) additions.push([cached, arena]);
      } else if (enrich.run(b.tankId ?? null, bonus, region, b.accountId, arena, b.playedAt, b.tankKey, b.mapName,
        region, bonus, region, bonus)?.changes) touched = true;
      if (b.ammoCost != null && b.consumableCost != null && !b.statsEstimated && b.result !== 'incomplete') {
        const updated = attachCosts.run(b.ammoCost, b.consumableCost, b.accountId, arena, b.playedAt, b.tankKey,
          b.mapName, region, b.credits, b.repairCost, b.netCredits, b.ammoCost, b.consumableCost);
        touched ||= !!updated.changes;
      }
      if (touched) changed++;
      if (b.stunAssist != null && b.source === 'replay' && bonus === 1 && !b.statsEstimated && b.result !== 'incomplete') {
        attachStun.run(b.stunAssist, b.accountId, arena, b.playedAt, b.tankKey, b.mapName, region, b.stunAssist);
      }
      if (b.replayEvidence && b.source === 'replay' && b.result !== 'incomplete' && !b.statsEstimated && bonus === 1) {
        const evidence = JSON.stringify(b.replayEvidence);
        attach.run(evidence, b.accountId, arena, b.playedAt, b.tankKey, b.mapName, region, evidence);
      }
    }
  });
  insertMany(battles);
  if (onStored) stored.forEach(onStored);
  // Publish only stored identities after the batch succeeds.
  for (const [cached, arena] of additions) cached.add(arena);
  return changed;
}

// Only enrich a garage result already matched on import. Never infer a new
// battle from the cache or overwrite a replay's cost breakdown.
export function restoreGarageCosts(accountId: number, region: string, reports: LocalReport[]) {
  const update = getDb().prepare(`
    UPDATE battles SET ammo_cost = ?, consumable_cost = ?
    WHERE account_id = ? AND region = ? AND arena_id = ? AND tank_id = ?
      AND source = 'report' AND bonus_type = 1 AND vehicle_count = 1 AND ${EXACT}
      AND abs(played_at - ?) <= 60000 AND result = ? AND damage = ? AND shots = ?
      AND credits = ? AND repair_cost = ? AND net_credits = ?
      AND ammo_cost IS NULL AND consumable_cost IS NULL
  `);
  return getDb().transaction(() => {
    let count = 0;
    for (const matches of Map.groupBy(reports, r => r.stats.arenaId).values()) {
      if (matches.length !== 1) continue;
      const { stats: b, start, accountId: owner } = matches[0];
      if (owner !== accountId || !b.tankId || b.ammoCost == null || b.consumableCost == null) continue;
      count += update.run(b.ammoCost, b.consumableCost, accountId, region, b.arenaId, b.tankId,
        start, b.result, b.damage, b.shots, b.credits, b.repairCost, b.netCredits).changes;
    }
    return count;
  })();
}

export function getBattleByArenaId(accountId: number, arenaId: string, region?: string): BattleRecord | null {
  const row = getDb()
    .prepare(`SELECT ${BATTLE_SELECT} FROM battles WHERE account_id = ? AND arena_id = ? AND ${REGION_MATCH}`)
    .get(accountId, arenaId, region ?? null) as Record<string, unknown> | undefined;
  if (!row) return null;
  return mapBattle(row);
}

// Keep replay detail out of session queries, trainer snapshots and the general
// battle list. Only a selected battle or a tank's short sample needs it.
export function getReplayEvidence(accountId: number, rows: Pick<BattleRecord, 'source' | 'id'>[], region?: string) {
  const evidence = new Map<number, ReplayEvidence>();
  const ids = rows.filter(b => b.source === 'replay').map(b => b.id);
  if (!ids.length) return evidence;
  const matches = getDb().prepare(`
    SELECT id, replay_evidence AS json FROM battles
    WHERE account_id = ? AND ${REGION_MATCH} AND id IN (${ids.map(() => '?').join(',')})
      AND source = 'replay' AND bonus_type = 1 AND vehicle_count = 1 AND ${EXACT}
      AND replay_evidence IS NOT NULL AND length(replay_evidence) <= 16384
  `).all(accountId, region ?? null, ...ids) as { id: number; json: string }[];
  for (const { id, json } of matches) {
    const parsed = evidenceSchema.safeParse(safeJsonParse(json, 'replay-evidence')).data;
    if (parsed) evidence.set(id, parsed);
  }
  return evidence;
}

export function getBattles(accountId: number, limit = 10, offset = 0, region?: string): BattleRecord[] {
  return (getDb()
    .prepare(`SELECT ${BATTLE_SELECT} FROM battles WHERE account_id = ? AND ${REGION_MATCH} ORDER BY played_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(accountId, region ?? null, limit, offset) as Record<string, unknown>[])
    .map(mapBattle);
}

export function getBattlesCount(accountId: number, region?: string): number {
  const row = getDb()
    .prepare(`SELECT COUNT(*) as count FROM battles WHERE account_id = ? AND ${REGION_MATCH}`)
    .get(accountId, region ?? null) as { count: number };
  return row.count;
}

/** Late reports keep the row ID of the pending replay. Count only new
 * identities that survived reconciliation, even when old duplicates merged. */
export function lastBattleRowId(): number {
  return (getDb().prepare('SELECT COALESCE(MAX(id), 0) AS id FROM battles').get() as { id: number }).id;
}

export function importedSince(accountId: number, rowId: number) {
  return getDb().prepare(`
    SELECT COUNT(*) AS added, COUNT(*) FILTER (WHERE result = 'incomplete') AS pending
    FROM battles WHERE account_id = ? AND id > ?
  `).get(accountId, rowId) as { added: number; pending: number };
}

function preparePartialRemoval(accountId: number) {
  const db = getDb();
  // Keep the first known row ID as the history anchor when the result arrives.
  const remove = db.prepare('DELETE FROM battles WHERE account_id = ? AND id = ?');
  const move = db.prepare("UPDATE battles SET id = ?, updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE account_id = ? AND id = ?");
  return (partialId: number, fullId: number | null) => {
    remove.run(accountId, partialId);
    if (fullId != null && partialId < fullId) move.run(partialId, accountId, fullId);
  };
}

/**
 * Removes copied partials and partials with a complete counterpart.
 *
 * WoT writes a 1-block replay when a player joins, then rewrites the same
 * file with block 2 (full stats) once the battle ends — even if the player
 * left early. The scan inserts the complete version under its real arenaUniqueID
 * while the original partial record stays, causing duplicates.
 *
 * Match account, tank, start time, map and battle format. A pending
 * replay may not carry the full report's mode or server.
 *
 * Returns the number of stale partial records deleted.
 */
export function cleanupPartialBattles(accountId: number, region?: string): number {
  const db = getDb();
  const matches = db.prepare(`
    SELECT p.id AS partialId, MIN(f.id) FILTER (WHERE f.arena_id NOT LIKE 'partial_%') AS fullId
    FROM battles p JOIN battles f
      ON f.account_id = p.account_id AND f.played_at = p.played_at AND f.tank_key = p.tank_key
      AND (p.region IS NULL OR f.region IS NULL OR p.region = f.region)
      AND f.map_name = p.map_name AND f.battle_type = p.battle_type
      AND (p.bonus_type IS NULL OR f.bonus_type IS NULL OR f.bonus_type = p.bonus_type)
    WHERE p.account_id = ? AND (? IS NULL OR p.region = ?) AND p.arena_id LIKE 'partial_%'
      AND (f.arena_id NOT LIKE 'partial_%' OR
        (f.stats_estimated > p.stats_estimated OR (f.stats_estimated = p.stats_estimated AND f.id < p.id)))
    GROUP BY p.id ORDER BY p.id
  `).all(accountId, region ?? null, region ?? null) as { partialId: number; fullId: number | null }[];
  if (!matches.length) return 0;
  const remove = preparePartialRemoval(accountId);
  db.transaction(() => {
    for (const { partialId, fullId } of matches) {
      remove(partialId, fullId);
    }
  })();
  invalidateKnownArenaIds(accountId);
  return matches.length;
}

/**
 * Returns all partial (incomplete) battle records for an account.
 * Used to match against temp.wotreplay on Windows where WoT doesn't
 * rewrite the dated replay file with full results for early-exit battles.
 */
export function getPartialBattles(accountId: number, region?: string) {
  return (getDb().prepare(`
    SELECT arena_id as arenaId, played_at as playedAt, tank_key as tankKey, result,
      map_name as mapName, battle_type as battleType, bonus_type as bonusType, tank_id as tankId
    FROM battles WHERE account_id = ? AND arena_id LIKE 'partial_%'
      AND ${REGION_MATCH} ORDER BY played_at DESC
  `).all(accountId, region ?? null)) as Pick<BattleRecord,
    'arenaId' | 'playedAt' | 'tankKey' | 'result' | 'mapName' | 'battleType' | 'bonusType' | 'tankId'>[];
}

/**
 * Replaces a partial battle record with complete data from temp.wotreplay.
 * The replacement takes the real arenaUniqueID and keeps the original row ID.
 */
export function resolvePartialBattle(
  accountId: number,
  partialArenaId: string,
  fullBattle: ImportedBattle,
): boolean {
  const db = getDb();
  const partial = getBattleByArenaId(accountId, partialArenaId, fullBattle.region);
  if (!partial || (partial.tankId && fullBattle.tankId && partial.tankId !== fullBattle.tankId) || !partialArenaId.startsWith('partial_') || fullBattle.accountId !== accountId ||
      fullBattle.playedAt !== partial.playedAt || fullBattle.tankKey !== partial.tankKey ||
      fullBattle.mapName !== partial.mapName || fullBattle.battleType !== partial.battleType ||
      (partial.bonusType != null && fullBattle.bonusType != null && partial.bonusType !== fullBattle.bonusType) ||
      fullBattle.result === 'incomplete') return false;
  const resolved = db.transaction(() => {
    insertBattles([fullBattle]);
    const full = getBattleByArenaId(accountId, fullBattle.arenaId, fullBattle.region);
    if (!full || full.id === partial.id || full.playedAt !== partial.playedAt || full.tankKey !== partial.tankKey ||
        full.mapName !== partial.mapName || full.battleType !== partial.battleType ||
        (partial.bonusType != null && full.bonusType != null && full.bonusType !== partial.bonusType)) return false;
    const remove = preparePartialRemoval(accountId);
    remove(partial.id, full.id);
    return true;
  })();
  if (resolved) knownArenaIdsCache.get(accountId)?.delete(partialArenaId);
  return resolved;
}

export function deleteBattlesForAccount(accountId: number): void {
  getDb().prepare('DELETE FROM battles WHERE account_id = ?').run(accountId);
  knownArenaIdsCache.delete(accountId);
}

// ---------------------------------------------------------------------------
// Abandoned battle backfill (see abandoned-backfill.ts)
// ---------------------------------------------------------------------------

/**
 * Returns every battle (resolved or still abandoned) played in (fromMs, toMs] —
 * the window bracketed by two WG tank-stat snapshots. Used to reconcile the
 * cumulative stat delta against battles we already know about, isolating the
 * contribution of any battle(s) still stuck at `result = 'incomplete'`.
 */
export function getBattlesInWindow(accountId: number, fromMs: number, toMs: number, region?: string): BattleRecord[] {
  return (getDb()
    .prepare(`SELECT ${BATTLE_SELECT} FROM battles WHERE account_id = ? AND played_at > ? AND played_at <= ? AND ${REGION_MATCH} ORDER BY played_at ASC`)
    .all(accountId, fromMs, toMs, region ?? null) as Record<string, unknown>[])
    .map(mapBattle);
}

export function saveLocalDetails(accountId: number, region: string, changes: Map<number, LocalBattleDetails>) {
  if (!changes.size) return 0;
  const db = getDb();
  const update = db.prepare(`UPDATE battles SET local_details = ?, updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE account_id = ? AND region = ? AND id = ? AND bonus_type = 1 AND vehicle_count = 1
      AND (result = 'incomplete' OR stats_estimated = 1) AND local_details IS NOT ?`);
  return db.transaction(() => {
    let count = 0;
    for (const [id, details] of changes) {
      const value = Object.keys(details).length ? JSON.stringify(details) : null;
      count += update.run(value, accountId, region, id, value).changes;
    }
    return count;
  })();
}

/** Strictly earlier full reports on this tank. Never include a selected game in its baseline. */
export function getPreviousReports(accountId: number, tank: string | number, beforeMs: number,
  limit = 30, mode?: string, region?: string): BattleRecord[] {
  const field = typeof tank === 'number' ? 'tank_id' : 'tank_key';
  return getDb().prepare(`
    SELECT ${BATTLE_SELECT} FROM battles
    WHERE account_id = ? AND ${field} = ? AND played_at < ? AND bonus_type = 1 AND vehicle_count = 1 AND ${EXACT}
      AND (? IS NULL OR battle_type = ?)
      AND ${REGION_MATCH}
    ORDER BY played_at DESC, id DESC LIMIT ?
  `).all(accountId, tank, beforeMs, mode ?? null, mode ?? null, region ?? null, limit)
    .map(row => mapBattle(row as Record<string, unknown>));
}

const ORDER_COLUMN: Record<SessionSort, string> = {
  playedAt: 'played_at',
  tankName: 'tank_name COLLATE NOCASE',
  mapName: 'battle_map_name(map_name) COLLATE NOCASE',
  result: "CASE result WHEN 'win' THEN 3 WHEN 'draw' THEN 2 WHEN 'loss' THEN 1 END",
  lifeTime: `CASE WHEN ${EXACT} AND ${VALID_LIFETIME} THEN life_time
    WHEN (result = 'incomplete' OR stats_estimated = 1) AND json_valid(local_details)
      THEN CASE WHEN json_type(local_details, '$.lifeTime') = 'integer'
        AND json_extract(local_details, '$.lifeTime') BETWEEN 1 AND 900
        THEN json_extract(local_details, '$.lifeTime') END END`,
  damage: "CASE WHEN result != 'incomplete' THEN damage END",
  assist: "CASE WHEN result != 'incomplete' THEN assist END",
  kills: "CASE WHEN result != 'incomplete' THEN kills END",
  wn8: 'battle_wn8(tank_id, tank_key, tank_name, bonus_type, result, damage, kills, spotted, dropped_capture, assist, stun_assist)',
  wnx: 'battle_wnx(tank_id, tank_key, tank_name, bonus_type, result, damage, kills, spotted, dropped_capture, assist, stun_assist)',
};

/** Filter and sort before pagination. Only visible rows need full battle metadata. */
export function getReviewPage(window: ReviewWindow, query: SessionQuery, count: number, mode?: string) {
  const earlyOnly = query.earlyOnly && !window.library;
  const { where, params } = matchWindow(window, query.tankKey, query.reportsOnly || earlyOnly);
  const { limit = 10, ascending, sort = 'playedAt', anchorId } = query;
  const direction = ascending ? 'ASC' : 'DESC';
  const order = sort === 'playedAt'
    ? `played_at ${direction}, id ${direction}`
    : `${ORDER_COLUMN[sort]} ${direction} NULLS LAST, played_at DESC, id DESC`;
  const early = earlyOnly ? ` AND ${EARLY_DEATH}` : '';
  const selection = `FROM battles WHERE ${where}${early}${mode ? ' AND battle_type = ?' : ''}`;
  if (mode) params.push(mode);
  let offset = query.offset ?? 0;
  if (anchorId != null) {
    const anchor = getDb().prepare(`
      SELECT position FROM (
        SELECT id, ROW_NUMBER() OVER (ORDER BY ${order}) - 1 AS position ${selection}
      ) WHERE id = ?
    `).get(...params, anchorId) as { position: number } | undefined;
    offset = anchor?.position ?? offset;
  }
  if (offset >= count) offset = Math.max(0, Math.ceil(count / limit) - 1) * limit;
  const rows = getDb().prepare(`SELECT ${BATTLE_SELECT} ${selection} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset).map(row => mapBattle(row as Record<string, unknown>));
  return { rows, offset };
}

/** All parsed battles on a given tank (matched by replay vehicle key). */
export function getBattlesForTankKey(accountId: number, tankKey: string, region?: string): BattleRecord[] {
  return (getDb()
    .prepare(`SELECT ${BATTLE_SELECT} FROM battles WHERE account_id = ? AND tank_key = ? AND ${REGION_MATCH} ORDER BY played_at ASC`)
    .all(accountId, tankKey, region ?? null) as Record<string, unknown>[])
    .map(mapBattle);
}

// Only a single, consistent local vehicle ID can identify the counters.
export function localTankId(accountId: number, key: string, region?: string) {
  const ids = getDb().prepare(`
    SELECT DISTINCT tank_id AS tankId FROM battles WHERE account_id = ? AND tank_key = ?
      AND bonus_type = 1 AND tank_id IS NOT NULL AND ${REGION_MATCH} LIMIT 2
  `).all(accountId, key, region ?? null) as { tankId: number }[];
  if (ids.length === 1) return ids[0].tankId;
}

/** Only verified Random starts are eligible for Random counter deltas. */
export function getUnresolvedAbandonedBattles(accountId: number, region?: string): BattleRecord[] {
  const rows = (getDb()
    .prepare(`SELECT ${BATTLE_SELECT} FROM battles WHERE account_id = ? AND result = 'incomplete'
      AND bonus_type = 1 AND ${REGION_MATCH} ORDER BY played_at DESC`)
    .all(accountId, region ?? null) as Record<string, unknown>[])
    .map(mapBattle);
  const known = new Map<string, number | undefined>();
  for (const row of rows) {
    if (row.tankId != null) continue;
    if (!known.has(row.tankKey)) known.set(row.tankKey, localTankId(accountId, row.tankKey, region));
    row.tankId = known.get(row.tankKey);
  }
  return rows;
}

export interface AbandonedBackfillPatch {
  result: 'win' | 'loss' | 'draw';
  damage: number;
  assist: number;
  kills: number;
  spotted: number;
  droppedCapture: number;
  xp: number;
  survived: boolean;
}

/** Fills in reconstructed stats for a battle that never got a replay result block. */
export function applyAbandonedBackfill(accountId: number, arenaId: string, patch: AbandonedBackfillPatch, source: 'wg' | 'dossier' = 'wg', tankId?: number): void {
  getDb().prepare(`
    UPDATE battles SET
      result = ?, damage = ?, assist = ?, kills = ?, spotted = ?,
      dropped_capture = ?, xp = ?, survived = ?, stats_estimated = 1, source = ?, tank_id = COALESCE(tank_id, ?)
    WHERE account_id = ? AND arena_id = ? AND result = 'incomplete'
  `).run(
    patch.result, patch.damage, patch.assist, patch.kills, patch.spotted,
    patch.droppedCapture, patch.xp, patch.survived ? 1 : 0, source, tankId ?? null,
    accountId, arenaId,
  );
}

// ---------------------------------------------------------------------------
// Scan state
// ---------------------------------------------------------------------------

export function getLastScanTime(accountId: number): number {
  const row = getDb()
    .prepare('SELECT last_scan_at FROM scan_state WHERE account_id = ?')
    .get(accountId) as { last_scan_at: number } | undefined;
  return row?.last_scan_at ?? 0;
}

export function setLastScanTime(accountId: number, time: number): void {
  getDb()
    .prepare('INSERT OR REPLACE INTO scan_state (account_id, last_scan_at) VALUES (?, ?)')
    .run(accountId, time);
}

/** One account-scoped evidence page. Keep the order chosen by the analysis. */
export function getEvidence(accountId: number, ids: number[], region?: string): BattleRecord[] {
  if (!ids.length) return [];
  const rows = getDb().prepare(`
    SELECT ${BATTLE_SELECT} FROM battles NOT INDEXED
    WHERE account_id = ? AND ${REGION_MATCH} AND id IN (SELECT value FROM json_each(?))
  `).all(accountId, region ?? null, JSON.stringify(ids)) as Record<string, unknown>[];
  const byId = new Map(rows.map(row => [row.id, mapBattle(row)]));
  return ids.flatMap(id => byId.get(id) ?? []);
}
