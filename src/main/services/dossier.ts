import type { BattleRecord } from '../../shared/types';
import { REGION_MATCH } from './review-window';
import { getDb } from './db';
import type { Dossier } from './wot-cache';
import { applyAbandonedBackfill, getBattlesForTankKey, type AbandonedBackfillPatch } from './repos/battles-repo';
import { safeJsonParse } from './repos/json';

export function saveDossiers(accountId: number, rows: Dossier[], region?: string): number {
  const db = getDb();
  const insert = db.prepare(`INSERT OR IGNORE INTO dossier_snapshots
    (account_id, tank_id, captured_at, counters) VALUES (?, ?, ?, ?)`);
  return db.transaction(() => {
    let count = 0;
    for (const row of rows) {
      count += insert.run(accountId, row.tankId, row.capturedAt, JSON.stringify({ ...row, region })).changes;
    }
    return count;
  })();
}

function loadDossiers(accountId: number, tankId: number, region?: string): Dossier[] {
  const rows = getDb().prepare(`SELECT counters FROM dossier_snapshots
    WHERE account_id = ? AND tank_id = ? ORDER BY captured_at`).all(accountId, tankId) as { counters: string }[];
  return rows.flatMap(r => {
    const row = safeJsonParse<Dossier & { region?: string }>(r.counters, 'dossier');
    return row && (!region || !row.region || row.region === region) ? [row] : [];
  });
}

export interface Totals {
  battles: number; wins: number; losses: number; draws: number; survived: number;
  damage: number; kills: number; spotted: number; dropped: number; assist: number;
}

export function sumBattles(battles: BattleRecord[]): Totals {
  const t = { battles: 0, wins: 0, losses: 0, draws: 0, survived: 0,
    damage: 0, kills: 0, spotted: 0, dropped: 0, assist: 0 };
  for (const b of battles) {
    if (b.result === 'incomplete') continue;
    t.battles++;
    t.wins += Number(b.result === 'win');
    t.losses += Number(b.result === 'loss');
    t.draws += Number(b.result === 'draw');
    t.survived += Number(b.survived);
    t.damage += b.damage;
    t.kills += b.kills;
    t.spotted += b.spotted;
    t.dropped += b.droppedCapture;
    t.assist += b.assist;
  }
  return t;
}

function totals(row: Dossier): Totals {
  return {
    battles: row.battles, wins: row.wins, losses: row.losses, draws: row.draws,
    survived: row.survivedBattles, damage: row.damageDealt, kills: row.frags,
    spotted: row.spotted, dropped: row.droppedCapturePoints, assist: row.assistedDamage,
  };
}

export function addTotals(to: Totals, from: Totals, factor = 1): void {
  for (const k of Object.keys(to) as (keyof Totals)[]) to[k] += factor * from[k];
}

interface Gap { tankId: number; pending: BattleRecord[]; stats: Totals }

// Consider disjoint windows only. A lifetime baseline of zero is valid only
// when we actually have every replay through the first observation.
export function dossierGaps(battles: BattleRecord[], snapshots: Dossier[], reconcile = false): Gap[] {
  const random = battles.filter(b => b.bonusType === 1).sort((a, b) => a.playedAt - b.playedAt);
  const gaps: Gap[] = [];
  let previous = sumBattles([]);
  let cursor = 0;
  for (const current of snapshots) {
    const start = cursor;
    while (cursor < random.length && random[cursor].playedAt <= current.capturedAt) cursor++;
    const window = random.slice(start, cursor);
    const diff = totals(current);
    addTotals(diff, previous, -1);
    previous = totals(current);
    if (!window.length || diff.battles !== window.length) continue;
    // Recalculate old estimates from independent reports only. A correction
    // elsewhere in this window can change the remainder or invalidate it.
    const pending = window.filter(b => b.result === 'incomplete' || (reconcile && b.source === 'dossier'));
    if (!pending.length || window.some(b => b.statsEstimated && b.source !== 'dossier')) continue;
    addTotals(diff, sumBattles(reconcile ? window.filter(b => b.source !== 'dossier') : window), -1);
    if (Object.values(diff).some(v => !Number.isSafeInteger(v) || v < 0) ||
        diff.wins + diff.losses + diff.draws !== pending.length || diff.survived > pending.length) continue;
    gaps.push({ tankId: current.tankId, pending, stats: diff });
  }
  return gaps;
}

export function gapsForTank(accountId: number, key: string, fallbackId?: number, reconcile = false, region?: string) {
  // Most vehicles have no local counters. Avoid materializing their entire
  // history for every session with a pending replay.
  const id = fallbackId ?? (getDb().prepare(`
    SELECT tank_id FROM battles WHERE account_id = ? AND tank_key = ?
      AND bonus_type = 1 AND tank_id IS NOT NULL AND ${REGION_MATCH} LIMIT 1
  `).get(accountId, key, region ?? null) as { tank_id: number } | undefined)?.tank_id;
  if (!id) return [];
  const snapshots = loadDossiers(accountId, id, region);
  if (!snapshots.length) return [];
  const battles = getBattlesForTankKey(accountId, key, region);
  if (battles.some(b => b.bonusType === 1 && b.tankId && b.tankId !== id)) return [];
  return dossierGaps(battles, snapshots, reconcile);
}

export function recoverSingleBattles(accountId: number, region?: string): number {
  const db = getDb();
  return db.transaction(() => {
    const candidates = db.prepare(`
      SELECT tank_key AS key, arena_id AS arenaId, source FROM battles
      WHERE account_id = ? AND ${REGION_MATCH} AND ((bonus_type = 1 AND result = 'incomplete') OR source = 'dossier')
    `).all(accountId, region ?? null) as { key: string; arenaId: string; source: string | null }[];
    const stale = new Set(candidates.filter(b => b.source === 'dossier').map(b => b.arenaId));
    const withdraw = db.prepare(`
      UPDATE battles SET result = 'incomplete', stats_estimated = 0, source = NULL, damage = 0,
        assist = 0, kills = 0, spotted = 0, dropped_capture = 0, xp = 0, survived = 0
      WHERE account_id = ? AND arena_id = ? AND source = 'dossier'
    `);
    let count = 0;
    for (const key of new Set(candidates.map(b => b.key))) {
      for (const { pending, stats, tankId } of gapsForTank(accountId, key, undefined, true, region)) {
        if (pending.length !== 1) continue;
        const battle = pending[0];
        const patch: AbandonedBackfillPatch = {
          result: stats.wins ? 'win' : stats.losses ? 'loss' : 'draw',
          damage: stats.damage, assist: stats.assist, kills: stats.kills,
          spotted: stats.spotted, droppedCapture: stats.dropped, survived: !!stats.survived,
          xp: 0, // Dossier XP excludes bonuses included in personal results.
        };
        if (stale.delete(battle.arenaId)) {
          if ((Object.keys(patch) as (keyof AbandonedBackfillPatch)[]).every(k => battle[k] === patch[k])) continue;
          withdraw.run(accountId, battle.arenaId);
        }
        applyAbandonedBackfill(accountId, battle.arenaId, patch, 'dossier', tankId);
        count++;
      }
    }
    // Missing or contradictory counters leave the battle visibly pending.
    for (const arenaId of stale) {
      withdraw.run(accountId, arenaId);
      count++;
    }
    return count;
  })();
}
