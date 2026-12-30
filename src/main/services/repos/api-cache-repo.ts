/**
 * Cached Wargaming API responses (tank details,
 * player info, WG data blobs) and archived reports (battle debriefs,
 * weekly coach reports).
 */
import type { AppConfig, BattleDebrief, WeeklyCoachReport } from '../../../shared/types';
import type { Wn8ExpEntry } from '../wargaming';
import { validExpected } from '../../../shared/utils/wn8';
import { diag } from '../diagnostics';
import { parseVehicleEncyclopedia, type WgVehicle } from '../wg-vehicles';
import { cachedPlayer, parseTankStats } from '../wg-stats';
import { REGION_MATCH } from '../review-window';
import { getDb } from '../db';
import { safeJsonParse } from './json';

// ---------------------------------------------------------------------------
// Tank details
// ---------------------------------------------------------------------------

type Owner = Pick<AppConfig, 'accountId' | 'region'>;
// Check both the owner key and payload. Legacy entries without an owner stay inaccessible.
function ownedTankEntry(data: string, owner: Owner) {
  const entry = safeJsonParse<Owner & { details: unknown }>(data, 'tank-details');
  return entry && entry.accountId === owner.accountId && entry.region === owner.region ? entry : null;
}

export function getTankDetails(tankId: number, owner: Owner): { data: unknown; updatedAt: number } | null {
  const row = getDb().prepare('SELECT data, updated_at FROM tank_details WHERE tank_id = ? AND account_id = ? AND region = ?')
    .get(tankId, owner.accountId, owner.region) as { data: string; updated_at: number } | undefined;
  if (!row) return null;
  const entry = ownedTankEntry(row.data, owner);
  return entry ? { data: entry.details, updatedAt: row.updated_at } : null;
}

export function saveTankDetails(tankId: number, details: unknown, { accountId, region }: Owner): void {
  const data = JSON.stringify({ accountId, region, details });
  getDb().prepare('INSERT OR REPLACE INTO tank_details (tank_id, data, updated_at, account_id, region) VALUES (?, ?, ?, ?, ?)').run(tankId, data, Date.now(), accountId, region);
}

// ---------------------------------------------------------------------------
// Player info
// ---------------------------------------------------------------------------

export function getPlayerInfo() {
  const row = getDb().prepare('SELECT data, updated_at FROM player_info WHERE id = 1').get() as { data: string; updated_at: number } | undefined;
  if (!row) return null;
  const player = cachedPlayer.safeParse(safeJsonParse(row.data, 'player-info'));
  return player.success ? { data: player.data, updatedAt: row.updated_at } : null;
}

export function savePlayerInfo(data: unknown): void {
  getDb().prepare('INSERT OR REPLACE INTO player_info (id, data, updated_at) VALUES (1, ?, ?)').run(JSON.stringify(data), Date.now());
}

export function clearPlayerInfoCache(): void {
  getDb().prepare('DELETE FROM player_info').run();
}

// ---------------------------------------------------------------------------
// WG data blobs (tank stats + encyclopedia)
// ---------------------------------------------------------------------------

function cachedVehicles(json: string) {
  return parseVehicleEncyclopedia(safeJsonParse(json, 'encyclopedia'), 'cache')?.vehicles ?? null;
}

/** Replay inspection needs only the dictionary, even if the account totals have expired. */
export function getCachedEncyclopedia(accountId: number, region?: string): Record<number, WgVehicle> | null {
  const row = getDb().prepare(`SELECT encyclopedia FROM wg_data_cache WHERE account_id = ? AND ${REGION_MATCH}`)
    .get(accountId, region ?? null) as { encyclopedia: string } | undefined;
  if (!row) return null;
  return cachedVehicles(row.encyclopedia);
}

export function getWgDataCache(accountId: number, region?: string) {
  const row = getDb()
    .prepare(`SELECT tank_stats, encyclopedia, updated_at FROM wg_data_cache WHERE account_id = ? AND (? IS NULL OR region = ?)`)
    .get(accountId, region ?? null, region ?? null) as { tank_stats: string; encyclopedia: string; updated_at: number } | undefined;
  if (!row) return null;
  const parsed = parseTankStats(safeJsonParse(row.tank_stats, 'tank-stats'), accountId);
  const encyclopedia = cachedVehicles(row.encyclopedia);
  if (!parsed || (parsed.total && !parsed.rows.length) || encyclopedia === null) return null;
  return {
    tankStats: parsed.rows,
    ...(parsed.missing || parsed.invalid ? { partial: true } : {}),
    encyclopedia,
    updatedAt: row.updated_at,
  };
}

export function saveWgDataCache(accountId: number, tankStats: unknown, encyclopedia: unknown, region?: string, observedAt = Date.now()): void {
  getDb()
    .prepare('INSERT OR REPLACE INTO wg_data_cache (account_id, region, tank_stats, encyclopedia, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(accountId, region ?? null, JSON.stringify(tankStats), JSON.stringify(encyclopedia), observedAt);
}

export function clearWgDataCache(accountId: number): void {
  getDb().prepare('DELETE FROM wg_data_cache WHERE account_id = ?').run(accountId);
}

/** Retain historical snapshots and advice, including legacy advice formats. */
export function clearDownloadedStats(owner: Owner): void {
  const db = getDb();
  db.transaction(() => {
    clearPlayerInfoCache();
    clearWgDataCache(owner.accountId);
    const rows = db.prepare('SELECT tank_id, data FROM tank_details WHERE account_id = ? AND region = ?')
      .all(owner.accountId, owner.region) as { tank_id: number; data: string }[];
    const remove = db.prepare('DELETE FROM tank_details WHERE tank_id = ? AND account_id = ? AND region = ?');
    const keep = db.prepare('UPDATE tank_details SET data = ? WHERE tank_id = ? AND account_id = ? AND region = ?');
    for (const { tank_id, data: stored } of rows) {
      const details = ownedTankEntry(stored, owner)?.details as { recommendations?: unknown } | undefined;
      if (details?.recommendations == null) remove.run(tank_id, owner.accountId, owner.region);
      else {
        const data = JSON.stringify({ accountId: owner.accountId, region: owner.region,
          details: { recommendations: details.recommendations } });
        keep.run(data, tank_id, owner.accountId, owner.region);
      }
    }
  })();
}

export function getStats(accountId: number, region?: string): { tanks: number; lastSync: string | null } {
  const row = getDb().prepare(`
    SELECT CASE WHEN json_valid(tank_stats) THEN json_array_length(tank_stats) ELSE 0 END AS tanks,
           updated_at AS last FROM wg_data_cache WHERE account_id = ? AND ${REGION_MATCH}
  `).get(accountId, region ?? null) as { tanks: number; last: number } | undefined;
  return { tanks: row?.tanks ?? 0, lastSync: row ? new Date(row.last).toLocaleString('en-US') : null };
}

// ---------------------------------------------------------------------------
// Battle Debriefs
// ---------------------------------------------------------------------------

export function getBattleDebrief(accountId: number, arenaId: string): BattleDebrief | null {
  const row = getDb()
    .prepare('SELECT json FROM battle_debriefs WHERE account_id = ? AND arena_id = ?')
    .get(accountId, arenaId) as { json: string } | undefined;
  if (!row) return null;
  return safeJsonParse<BattleDebrief>(row.json, 'battle-debrief');
}

// ---------------------------------------------------------------------------
// Weekly Reports
// ---------------------------------------------------------------------------

export function getWeeklyReport(accountId: number, isoWeek: string): WeeklyCoachReport | null {
  const row = getDb()
    .prepare('SELECT json FROM weekly_reports WHERE account_id = ? AND iso_week = ?')
    .get(accountId, isoWeek) as { json: string } | undefined;
  if (!row) return null;
  return safeJsonParse<WeeklyCoachReport>(row.json, 'weekly-report');
}

export function listWeeklyReports(accountId: number, limit = 10, offset = 0): { isoWeek: string; createdAt: number }[] {
  return getDb()
    .prepare('SELECT iso_week as isoWeek, created_at as createdAt FROM weekly_reports WHERE account_id = ? ORDER BY iso_week DESC LIMIT ? OFFSET ?')
    .all(accountId, limit, offset) as { isoWeek: string; createdAt: number }[];
}

export function getExpectedValues() {
  const row = getDb().prepare('SELECT updated_at, data FROM expected_values WHERE id = 1')
    .get() as { updated_at: number; data: string } | undefined;
  if (!row) return null;
  const entries = safeJsonParse<(Wn8ExpEntry | null)[]>(row.data, 'xvm');
  if (!Array.isArray(entries)) {
    diag('network', 'xvm-invalid', 'warn', { cached: true });
    return null;
  }
  const values = new Map<number, Wn8ExpEntry>();
  let missing = 0, invalid = 0;
  for (const entry of entries) {
    if (entry == null) { missing++; continue; }
    if (!Number.isSafeInteger(entry.tankId) || entry.tankId <= 0 || !validExpected(entry) || values.has(entry.tankId)) {
      invalid++;
      continue;
    }
    values.set(entry.tankId, entry);
  }
  if (missing || invalid) diag('network', 'xvm-partial', 'warn', { missing, invalid, total: entries.length, cached: true });
  return values.size ? { values, updatedAt: row.updated_at } : null;
}

export function saveExpectedValues(values: Map<number, Wn8ExpEntry>, updatedAt: number) {
  getDb().prepare('INSERT OR REPLACE INTO expected_values (id, updated_at, data) VALUES (1, ?, ?)')
    .run(updatedAt, JSON.stringify([...values.values()]));
}
