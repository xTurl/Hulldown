import type { BattleRecord } from '../../shared/types';
import type { AbandonedBackfillPatch } from './repos/battles-repo';
import type { TankStatSnapshot } from './repos/tank-snapshots-repo';

export interface Totals {
  battles: number; wins: number; losses: number; draws: number; survived: number;
  damage: number; kills: number; spotted: number; dropped: number; assist: number;
}

export function emptyTotals(): Totals {
  return { battles: 0, wins: 0, losses: 0, draws: 0, survived: 0,
    damage: 0, kills: 0, spotted: 0, dropped: 0, assist: 0 };
}

export function sumBattles(battles: BattleRecord[]): Totals {
  const t = emptyTotals();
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

export function snapshotTotals(row: TankStatSnapshot): Totals {
  return {
    battles: row.battles, wins: row.wins, losses: row.losses, draws: row.draws,
    survived: row.survivedBattles, damage: row.damageDealt, kills: row.frags,
    spotted: row.spotted, dropped: row.droppedCapturePoints, assist: row.assistedDamage,
  };
}

export function addTotals(to: Totals, from: Totals, factor = 1): void {
  for (const k of Object.keys(to) as (keyof Totals)[]) to[k] += factor * from[k];
}

// Only a consistent remainder can account for the missing games.
export function validRemainder(stats: Totals, pending: number): boolean {
  return Object.values(stats).every(n => Number.isSafeInteger(n) && n >= 0)
    && stats.wins + stats.losses + stats.draws === pending && stats.survived <= pending;
}

export function singleBattlePatch(stats: Totals, xp: number): AbandonedBackfillPatch {
  return {
    result: stats.wins ? 'win' : stats.losses ? 'loss' : 'draw',
    damage: stats.damage, assist: stats.assist, kills: stats.kills,
    spotted: stats.spotted, droppedCapture: stats.dropped, survived: !!stats.survived, xp,
  };
}
