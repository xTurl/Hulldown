import type { BattleRecord } from '../../shared/types';
import { RECENT_RESULT_WINDOW } from '../../shared/utils/time';
import { hasBattleCoach, validLifetime } from '../../shared/utils/training';
import { isReport } from './drill';
import { duration } from './format';

export type BattleView = 'stats' | 'coach';

export { hasBattleCoach, isCoachBattle } from '../../shared/utils/training';

export function battleCoachHint(b: BattleRecord, now: number) {
  if (hasBattleCoach(b)) return 'Coach report';
  if ((b.vehicleCount ?? 1) !== 1) return 'This result combines several vehicles. The coach needs a report for one vehicle.';
  if (b.bonusType == null) return 'The game mode is unknown. The coach can only review confirmed Random Battles.';
  if (b.bonusType !== 1) return 'The coach only reviews Random Battles.';
  if (b.counterGroup) return 'These counters cover several battles. The coach needs a separate report for this battle.';
  if (b.result !== 'incomplete') return 'This estimate comes from tank counters. It does not show how you played this battle.';
  return battleStatus(b, now) === 'Pending'
    ? 'The final result has not arrived yet. The coach will be available if Hulldown finds the full report on a scan.'
    : 'Hulldown could not find a full result for this battle in the replay or the garage.';
}

export function battleStatus(b: BattleRecord, now: number) {
  if (b.result !== 'incomplete') return b.result;
  if (b.counterGroup) return 'Group only';
  return now - b.playedAt < RECENT_RESULT_WINDOW ? 'Pending' : 'No report';
}

export function battleTimeParts(b: BattleRecord) {
  if (isReport(b)) {
    return { alive: validLifetime(b) ? duration(b.lifeTime) : '—', total: duration(b.duration) };
  }
  const local = b.localDetails;
  const alive = local?.lifeTime ? (local.lifeSource === 'dossier' ? '' : '~') + duration(local.lifeTime) : '—';
  const total = local?.duration ? '~' + duration(local.duration)
    : local?.durationLimit ? '≤' + duration(local.durationLimit) : '—';
  return { alive, total };
}

export function battleTimes(b: BattleRecord) {
  const { alive, total } = battleTimeParts(b);
  return alive === '—' && total === '—' ? '—' : alive + ' / ' + total;
}
