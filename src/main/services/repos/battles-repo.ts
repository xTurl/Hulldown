/**
 * Battles repository: CRUD for the parsed-replay battle database and
 * the per-account replay scan state. Pure persistence — analytical
 * aggregations live in battle-analytics.ts.
 */
import type { BattleRecord, SessionQuery, SessionSort } from '../../../shared/types';
import { getDb } from '../db';
import { safeJsonParse } from './json';
import { EARLY_DEATH, EXACT, REGION_MATCH, VALID_LIFETIME, matchWindow, type ReviewWindow } from '../review-window';

const BATTLE_SELECT = `
  id, account_id as accountId, arena_id as arenaId, played_at as playedAt, updated_at as updatedAt,
  tank_key as tankKey, tank_name as tankName, map_name as mapName,
  battle_type as battleType, result, damage, assist, kills, shots, hits, pens,
  spotted, xp, credits, survived, duration, dropped_capture as droppedCapture,
  damage_received as damageReceived, damage_blocked as damageBlocked,
  repair_cost as repairCost, net_credits as netCredits,
  mark_of_mastery as markOfMastery, marks_on_gun as marksOnGun,
  life_time as lifeTime, achievements, abandoned, stats_estimated as statsEstimated,
  tank_id as tankId, bonus_type as bonusType, source, vehicle_count as vehicleCount
`;

function mapBattle(r: Record<string, unknown>): BattleRecord {
  return {
    ...r,
    survived: r.survived === 1,
    abandoned: r.abandoned === 1,
    statsEstimated: r.statsEstimated === 1,
    achievements: typeof r.achievements === 'string'
      ? safeJsonParse<number[]>(r.achievements, `battles #${r.id} achievements`) ?? []
      : [],
  } as BattleRecord;
}

// In-memory cache: avoids re-fetching all 16k arena IDs from DB on every scan cycle.
// Populated lazily on first call per account; updated incrementally after each insertBattles.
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

/** Drop the in-memory arena-ID cache for all accounts (used by full cache wipe). */
export function clearKnownArenaIdsCache(): void {
  knownArenaIdsCache.clear();
}

type ImportedBattle = BattleRecord & { region?: string };

/** Number of rows added or corrected. The scanner separately counts new battles. */
export function insertBattles(battles: ImportedBattle[]): number {
  let changed = 0;
  const enrich = getDb().prepare(`
    UPDATE battles SET tank_id = COALESCE(tank_id, ?), bonus_type = COALESCE(?, bonus_type),
      region = COALESCE(region, ?)
    WHERE account_id = ? AND arena_id = ? AND played_at = ? AND tank_key = ?
      AND (region IS NULL OR ? IS NULL OR region = ?)
      AND ((bonus_type IS NULL AND ? IS NOT NULL) OR (region IS NULL AND ? IS NOT NULL)
        OR ((result = 'incomplete' OR source = 'dossier') AND bonus_type != ?))
  `);
  // Legacy versions rounded 64-bit arena IDs through Number. Keep existing
  // references (including AI reports) when re-indexing the same replay.
  const legacy = getDb().prepare(`
    SELECT arena_id FROM battles WHERE account_id = ? AND arena_id = ? AND played_at = ? AND tank_key = ?
  `);
  // Partial IDs use filenames. Renaming a copy must not create another
  // attempt. Keep the original file as the anchor for late reports.
  const duplicate = getDb().prepare(`
    SELECT 1 FROM battles WHERE account_id = ? AND played_at = ? AND tank_key = ?
      AND (region IS NULL OR ? IS NULL OR region = ?)
      AND map_name = ? AND battle_type = ? AND (bonus_type IS NULL OR ? IS NULL OR bonus_type = ?)
      AND arena_id != ?
  `);
  // Only an actual result block for the same start and vehicle can correct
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
      ${fields.map(f => `${f} = excluded.${f}`).join(', ')},
      tank_id = CASE WHEN excluded.vehicle_count > 1 THEN NULL ELSE COALESCE(excluded.tank_id, battles.tank_id) END,
      region = COALESCE(battles.region, excluded.region),
      bonus_type = COALESCE(excluded.bonus_type, battles.bonus_type)
    WHERE excluded.source = 'replay' AND excluded.result != 'incomplete'
      AND excluded.stats_estimated = 0 AND excluded.played_at = battles.played_at
      AND excluded.tank_key = battles.tank_key
      AND (battles.region IS NULL OR excluded.region IS NULL OR battles.region = excluded.region)
      AND (${fields.map(f => `battles.${f} IS NOT excluded.${f}`).join(' OR ')}
        OR (excluded.tank_id IS NOT NULL AND battles.tank_id IS NOT excluded.tank_id)
        OR (excluded.bonus_type IS NOT NULL AND battles.bonus_type IS NOT excluded.bonus_type))
  `);
  const insertMany = getDb().transaction((rows: ImportedBattle[]) => {
    for (const b of rows) {
      const region = b.region ?? null;
      const bonus = b.bonusType ?? null;
      if (b.result === 'incomplete' && duplicate.get(b.accountId, b.playedAt, b.tankKey,
        region, region, b.mapName, b.battleType, bonus, bonus, b.arenaId)) continue;
      const rounded = String(Number(b.arenaId));
      const arena = rounded !== b.arenaId && /^\d+$/.test(b.arenaId) &&
        legacy.get(b.accountId, rounded, b.playedAt, b.tankKey) ? rounded : b.arenaId;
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
      if (change?.changes) changed++;
      else if (enrich.run(b.tankId ?? null, bonus, region, b.accountId, arena, b.playedAt, b.tankKey,
        region, region, bonus, region, bonus)?.changes) changed++;
    }
  });
  insertMany(battles);
  // Update the in-memory knownIds cache so the next scan doesn't re-query the DB.
  // INSERT OR IGNORE means duplicates are silently dropped; adding to a Set is idempotent.
  for (const b of battles) {
    const cached = knownArenaIdsCache.get(b.accountId);
    if (cached) cached.add(b.arenaId);
  }
  return changed;
}

export function getBattleByArenaId(accountId: number, arenaId: string, region?: string): BattleRecord | null {
  const row = getDb()
    .prepare(`SELECT ${BATTLE_SELECT} FROM battles WHERE account_id = ? AND arena_id = ? AND ${REGION_MATCH}`)
    .get(accountId, arenaId, region ?? null) as Record<string, unknown> | undefined;
  if (!row) return null;
  return mapBattle(row);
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

/**
 * Removes copied partials and partials with a complete counterpart.
 *
 * WoT writes a 1-block replay when a player joins, then rewrites the same
 * file with block 2 (full stats) once the battle ends — even if the player
 * left early. The scan inserts the complete version under its real arenaUniqueID
 * while the original partial_<filename> record stays, causing duplicates.
 *
 * Match account, tank, start time, map and battle format. A pending
 * replay may not carry the full report's mode or server.
 *
 * Returns the number of stale partial records deleted.
 */
export function cleanupPartialBattles(accountId: number): number {
  const db = getDb();
  const matches = db.prepare(`
    SELECT p.id AS partialId, MIN(f.id) FILTER (WHERE f.arena_id NOT LIKE 'partial_%') AS fullId
    FROM battles p JOIN battles f
      ON f.account_id = p.account_id AND f.played_at = p.played_at AND f.tank_key = p.tank_key
      AND (p.region IS NULL OR f.region IS NULL OR p.region = f.region)
      AND f.map_name = p.map_name AND f.battle_type = p.battle_type
      AND (p.bonus_type IS NULL OR f.bonus_type IS NULL OR f.bonus_type = p.bonus_type)
    WHERE p.account_id = ? AND p.arena_id LIKE 'partial_%'
      AND (f.arena_id NOT LIKE 'partial_%' OR
        (f.stats_estimated > p.stats_estimated OR (f.stats_estimated = p.stats_estimated AND f.id < p.id)))
    GROUP BY p.id ORDER BY p.id
  `).all(accountId) as { partialId: number; fullId: number | null }[];
  if (!matches.length) return 0;
  // Keep the first known row ID as the history anchor when the result arrives.
  const remove = db.prepare('DELETE FROM battles WHERE account_id = ? AND id = ?');
  const move = db.prepare("UPDATE battles SET id = ?, updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE account_id = ? AND id = ?");
  db.transaction(() => {
    for (const { partialId, fullId } of matches) {
      remove.run(accountId, partialId);
      if (fullId != null && partialId < fullId) move.run(partialId, accountId, fullId);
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
export function getPartialBattles(accountId: number, region?: string): Array<{ arenaId: string; playedAt: number; tankKey: string }> {
  return (getDb().prepare(`
    SELECT arena_id as arenaId, played_at as playedAt, tank_key as tankKey
    FROM battles WHERE account_id = ? AND arena_id LIKE 'partial_%'
      AND (? IS NULL OR region IS NULL OR region = ?)
  `).all(accountId, region ?? null, region ?? null)) as Array<{ arenaId: string; playedAt: number; tankKey: string }>;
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
  const partial = getBattleByArenaId(accountId, partialArenaId);
  if (!partial || !partialArenaId.startsWith('partial_') || fullBattle.accountId !== accountId ||
      fullBattle.playedAt !== partial.playedAt || fullBattle.tankKey !== partial.tankKey ||
      fullBattle.mapName !== partial.mapName || fullBattle.battleType !== partial.battleType ||
      (partial.bonusType != null && fullBattle.bonusType != null && partial.bonusType !== fullBattle.bonusType) ||
      fullBattle.result === 'incomplete') return false;
  const resolved = db.transaction(() => {
    insertBattles([fullBattle]);
    const full = getBattleByArenaId(accountId, fullBattle.arenaId);
    if (!full || full.id === partial.id || full.playedAt !== partial.playedAt || full.tankKey !== partial.tankKey) return false;
    db.prepare('DELETE FROM battles WHERE account_id = ? AND id = ?').run(accountId, partial.id);
    if (full.id > partial.id) {
      db.prepare("UPDATE battles SET id = ?, updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE account_id = ? AND id = ?").run(partial.id, accountId, full.id);
    }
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

/** Strictly earlier full reports on this tank. Never include a selected game in its baseline. */
export function getPreviousReports(accountId: number, tank: string | number, beforeMs: number,
  limit = 30, mode?: string, region?: string): BattleRecord[] {
  const field = typeof tank === 'number' ? 'tank_id' : 'tank_key';
  return getDb().prepare(`
    SELECT ${BATTLE_SELECT} FROM battles
    WHERE account_id = ? AND ${field} = ? AND played_at < ? AND bonus_type = 1 AND ${EXACT}
      AND (? IS NULL OR battle_type = ?)
      AND (? IS NULL OR region IS NULL OR region = ?)
    ORDER BY played_at DESC, id DESC LIMIT ?
  `).all(accountId, tank, beforeMs, mode ?? null, mode ?? null, region ?? null, region ?? null, limit)
    .map(row => mapBattle(row as Record<string, unknown>));
}

const ORDER_COLUMN: Record<SessionSort, string> = {
  playedAt: 'played_at',
  tankName: 'tank_name COLLATE NOCASE',
  mapName: 'map_name COLLATE NOCASE',
  result: "CASE result WHEN 'win' THEN 3 WHEN 'draw' THEN 2 WHEN 'loss' THEN 1 END",
  lifeTime: `CASE WHEN ${EXACT} AND ${VALID_LIFETIME} THEN life_time END`,
  damage: "CASE WHEN result != 'incomplete' THEN damage END",
  assist: "CASE WHEN result != 'incomplete' THEN assist END",
  kills: "CASE WHEN result != 'incomplete' THEN kills END",
  wn8: 'battle_wn8(tank_id, tank_key, tank_name, bonus_type, result, damage, kills, spotted, dropped_capture, assist)',
  wnx: 'battle_wnx(tank_id, tank_key, tank_name, bonus_type, result, damage, kills, spotted, dropped_capture, assist)',
};

/** Filter and sort before pagination. Only visible rows need full battle metadata. */
export function getReviewPage(window: ReviewWindow, query: SessionQuery, count: number, mode?: string) {
  const { where, params } = matchWindow(window, query.tankKey, query.reportsOnly);
  const { limit = 10, ascending, sort = 'playedAt', anchorId } = query;
  const direction = ascending ? 'ASC' : 'DESC';
  const order = sort === 'playedAt'
    ? `played_at ${direction}, id ${direction}`
    : `${ORDER_COLUMN[sort]} ${direction} NULLS LAST, played_at DESC, id DESC`;
  const early = query.earlyOnly && !window.library ? ` AND ${EXACT} AND ${EARLY_DEATH}` : '';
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

/** Returns all battles still stuck at `result = 'incomplete'` for an account (candidates for backfill). */
export function getUnresolvedAbandonedBattles(accountId: number, region?: string): BattleRecord[] {
  return (getDb()
    .prepare(`SELECT ${BATTLE_SELECT} FROM battles WHERE account_id = ? AND result = 'incomplete' AND (bonus_type IS NULL OR bonus_type = 1) AND ${REGION_MATCH}`)
    .all(accountId, region ?? null) as Record<string, unknown>[])
    .map(mapBattle);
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
  const rows = getDb().prepare(`
    SELECT ${BATTLE_SELECT} FROM battles NOT INDEXED
    WHERE account_id = ? AND ${REGION_MATCH} AND id IN (SELECT value FROM json_each(?))
  `).all(accountId, region ?? null, JSON.stringify(ids)) as Record<string, unknown>[];
  const byId = new Map(rows.map(row => [row.id, mapBattle(row)]));
  return ids.flatMap(id => byId.get(id) ?? []);
}
