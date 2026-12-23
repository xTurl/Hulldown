import type { BattleRecord } from '../types';
import type { Goal, Reference } from '../types/drill';

export function isReport(b: BattleRecord) {
  return b.result !== 'incomplete' && !b.statsEstimated && b.source !== 'wg' && b.source !== 'dossier';
}

function matches(b: BattleRecord, g: Goal) {
  return isReport(b) && b.tankKey === g.key && b.bonusType === 1 && (!g.mode || g.mode === b.battleType);
}

export function attempt(b: BattleRecord, g: Goal): number | null {
  if (!matches(b, g)) return null;
  if (g.kind === 'opening') {
    return b.lifeTime > 0 && b.lifeTime <= b.duration ? b.lifeTime : null;
  }
  if (g.kind === 'accuracy' || g.kind === 'penetration') {
    if (b.tankType === 'SPG' || !(b.shots >= b.hits && b.hits >= b.pens && b.pens >= 0)) return null;
    const accuracy = g.kind === 'accuracy';
    const denominator = accuracy ? b.shots : b.hits;
    const numerator = accuracy ? b.hits : b.pens;
    if (!(denominator >= (accuracy ? 5 : 4)) || !(numerator >= 0 && numerator <= denominator)) return null;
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
