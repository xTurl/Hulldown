import type { BattleRecord } from '../types';
import type { Goal, Reference } from '../types/drill';

export const OPENING_SECONDS = 120;

type Timing = Pick<BattleRecord, 'duration' | 'lifeTime'>;
export function validLifetime(b: Timing) {
  return b.lifeTime > 0 && b.lifeTime <= b.duration;
}

// SQLite projections expose survived as 0/1, mapped battle records as booleans.
export function earlyExit(b: Timing & { survived: boolean | number }) {
  return !b.survived && validLifetime(b) && b.lifeTime < OPENING_SECONDS;
}

export function validShooting(b: Pick<BattleRecord, 'shots' | 'hits' | 'pens'>, metric: 'accuracy' | 'penetration') {
  return b.shots >= b.hits && b.hits >= b.pens && b.pens >= 0
    && (metric === 'accuracy' ? b.shots >= 5 : b.hits >= 4);
}

export type Report = BattleRecord & { result: 'win' | 'loss' | 'draw' };

export function isReport(b: BattleRecord): b is Report {
  return b.result !== 'incomplete' && !b.statsEstimated && b.source !== 'wg' && b.source !== 'dossier';
}

export function isCoachBattle(b: BattleRecord) {
  return b.bonusType === 1 && (b.vehicleCount ?? 1) === 1;
}

export function hasBattleCoach(b: BattleRecord): b is Report & { bonusType: 1 } {
  return isCoachBattle(b) && isReport(b) && !b.counterGroup;
}

export function canReadBattleMap(b: BattleRecord) {
  return hasBattleCoach(b) && validLifetime(b) && (b.source === 'replay' || b.source === 'report');
}

// A recording can supply timestamps even before a result is available.
// Playback is separate from eligibility for coaching and scoring.
export function canReadRecordingEvents(b: BattleRecord) {
  return isCoachBattle(b) && (b.result === 'incomplete' || !!b.statsEstimated) && b.arenaId.startsWith('partial_');
}

function matches(b: BattleRecord, g: Goal) {
  return hasBattleCoach(b) && b.tankKey === g.key && (!g.mode || g.mode === b.battleType);
}

export function attempt(b: BattleRecord, g: Goal): number | null {
  if (!matches(b, g)) return null;
  if (g.kind === 'opening') {
    return validLifetime(b) ? b.lifeTime : null;
  }
  if (g.kind === 'accuracy' || g.kind === 'penetration') {
    if (b.tankType === 'SPG' || !validShooting(b, g.kind)) return null;
    const accuracy = g.kind === 'accuracy';
    const denominator = accuracy ? b.shots : b.hits;
    const numerator = accuracy ? b.hits : b.pens;
    return (numerator * 100) / denominator;
  }
  return Number.isFinite(b[g.kind]) ? b[g.kind] : null;
}

export function completion(b: BattleRecord, g: Goal): boolean | null {
  const value = attempt(b, g);
  if (g.kind === 'opening' && b.survived && matches(b, g)) return true;
  return value == null ? null : value >= g.target;
}

export function summarizeAttempts(rows: BattleRecord[], goal: Goal): Reference | null {
  if (!rows.length) return null;
  const scores = rows.map((b) => completion(b, goal));
  const times = rows.map((b) => b.playedAt);
  const average = (field: 'damage' | 'assist') => Math.round(rows.reduce((n, b) => n + b[field], 0) / rows.length);
  return {
    first: Math.min(...times),
    last: Math.max(...times),
    count: rows.length,
    damage: average('damage'),
    assist: average('assist'),
    met: scores.filter(Boolean).length,
    known: scores.filter((s) => s != null).length,
  };
}
