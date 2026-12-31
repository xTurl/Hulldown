import type { BattleRecord } from '../../shared/types';
import type { WnxTotals } from '../../shared/utils/wnx';
import { needsStun } from './wg-data';
import { wnxForTank } from './wnx-data';

// The garage/dossier and older databases contain radio and track assistance
// only. An artillery report must explicitly record stun, including a real zero.
// Keep these counters separate so reconciling a dossier never subtracts stun.
export interface StunSample {
  stunBattles: number;
  stunDamage: number;
  stunKills: number;
  stunSpots: number;
  stunAssistance: number;
}

export const STUN_SAMPLE = `
  COUNT(stun_assist) AS stunBattles,
  TOTAL(damage) FILTER (WHERE stun_assist IS NOT NULL) AS stunDamage,
  TOTAL(kills) FILTER (WHERE stun_assist IS NOT NULL) AS stunKills,
  TOTAL(spotted) FILTER (WHERE stun_assist IS NOT NULL) AS stunSpots,
  TOTAL(assist + stun_assist) AS stunAssistance
`;

// Artillery uses the measured stun subset, which excludes all tank counters.
// An unrated tank cannot make an otherwise exact WNX approximate either.
export function includesEstimatedWnx(group: ReturnType<typeof reportWnx>, estimates: number) {
  return estimates > 0 && !!group.wnxExpected && !group.wnxTotals;
}

export function reportWnx(id?: number, sample?: StunSample |
  Pick<BattleRecord, 'stunAssist' | 'result' | 'damage' | 'kills' | 'spotted' | 'assist'>[]) {
  const wnxExpected = wnxForTank(id);
  if (!id || !wnxExpected || !needsStun(id)) return { wnxExpected };
  const wnxTotals: WnxTotals = { battles: 0, damage: 0, kills: 0, spotted: 0, assist: 0 };
  if (Array.isArray(sample)) {
    for (const b of sample) {
      if (b.stunAssist == null || b.result === 'incomplete') continue;
      wnxTotals.battles++;
      wnxTotals.damage += b.damage;
      wnxTotals.kills += b.kills;
      wnxTotals.spotted += b.spotted;
      wnxTotals.assist += b.assist + b.stunAssist;
    }
  } else if (sample) {
    wnxTotals.battles = sample.stunBattles;
    wnxTotals.damage = sample.stunDamage;
    wnxTotals.kills = sample.stunKills;
    wnxTotals.spotted = sample.stunSpots;
    wnxTotals.assist = sample.stunAssistance;
  }
  return { wnxExpected, wnxTotals };
}
