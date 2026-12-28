import { OPENING_SECONDS } from '../../shared/utils/training';
import type { SessionQuery } from '../../shared/types';
import { DAY, MINUTE } from '../../shared/utils/time';
import { getDb } from './db';

export function localStart(days: number, now: Date): number {
  return days > 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1).getTime() : 0;
}

/** Older IPC callers pass durations in ms. Whole days denote local calendar ranges. */
export function analyticsStart(sinceMs: number, now: Date): number {
  if (sinceMs <= 0) return 0;
  return sinceMs % DAY === 0 ? localStart(sinceMs / DAY, now) : now.getTime() - sinceMs;
}

export interface ReviewWindow {
  accountId: number;
  region?: string;
  first: number;
  last: number;
  mapName?: string;
  library?: boolean;
}

/** Session boundaries use all Random starts, including games awaiting a report.
 * Read until the next boundary instead of truncating long sessions at a row cap.
 * A historical link starts at the given battle and walks forward to the gap. */
export function sessionWindows(accountId: number, limit: number, now: number, start?: number, region?: string): ReviewWindow[] {
  const oldestFirst = start != null;
  const rows = getDb().prepare(`
    SELECT played_at AS at FROM battles
    WHERE account_id = ? AND bonus_type = 1 AND vehicle_count = 1 AND played_at BETWEEN ? AND ?
      AND ${REGION_MATCH}
    ORDER BY played_at ${oldestFirst ? 'ASC' : 'DESC'}
  `).iterate(accountId, start ?? 0, now, region ?? null) as Iterable<{ at: number }>;

  const sessions: ReviewWindow[] = [];
  let previous: number | undefined;
  for (const { at } of rows) {
    if (previous == null || Math.abs(previous - at) > 30 * MINUTE) {
      if (sessions.length >= limit || (oldestFirst && at !== start)) break;
      sessions.push({ accountId, region, first: at, last: at });
    } else {
      const current = sessions[sessions.length - 1];
      if (oldestFirst) current.last = at;
      else current.first = at;
    }
    previous = at;
  }
  return sessions;
}

export function reviewWindow(accountId: number, query: SessionQuery, now: Date, region?: string): ReviewWindow {
  const { period, sessionStart, day, fromMs = 0, mapName } = query;
  let first = typeof period === 'number' ? localStart(period, now) : 0;
  let last = now.getTime();
  if (period === 'last' || sessionStart != null) {
    const [range] = sessionWindows(accountId, 1, last, sessionStart, region);
    first = range?.first ?? 0;
    last = range?.last ?? -1;
  }
  if (day) {
    const [year, month, date] = day.split('-').map(Number);
    first = Math.max(first, new Date(year, month - 1, date).getTime());
    last = Math.min(last, new Date(year, month - 1, date + 1).getTime() - 1);
  }
  return { accountId, region, first: Math.max(first, fromMs), last, mapName, library: period === 'library' };
}

// Legacy reports predate the region column. Never guess a missing region.
export const REGION_MATCH = '(region IS NULL OR region = COALESCE(?, region))';
export const EXACT = "result != 'incomplete' AND stats_estimated = 0 AND (source IS NULL OR source IN ('replay', 'report'))";
export const VALID_LIFETIME = 'life_time > 0 AND life_time <= duration';
export const EARLY_DEATH = `${VALID_LIFETIME} AND survived = 0 AND life_time < ${OPENING_SECONDS}`;

export const MULTI_VEHICLE_KEY = 'frontline:multiple';
export const LIBRARY_TANK = `CASE WHEN vehicle_count > 1 THEN '${MULTI_VEHICLE_KEY}' ELSE tank_key END`;

export function matchWindow(window: ReviewWindow, key?: string, exact = false) {
  const { accountId, first, last, library, mapName } = window;
  const params: (number | string)[] = [accountId, first, last];
  let where = 'account_id = ? AND played_at BETWEEN ? AND ?';
  if (window.region != null) { where += ' AND (region IS NULL OR region = ?)'; params.push(window.region); }
  if (!library) where += ' AND bonus_type = 1 AND vehicle_count = 1';
  if (mapName != null) { where += ' AND map_name = ?'; params.push(mapName); }
  if (key != null) { where += ` AND ${library ? LIBRARY_TANK : 'tank_key'} = ?`; params.push(key); }
  if (exact) where += ` AND ${EXACT}`;
  return { where, params };
}
