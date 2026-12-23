import type { BattleRecord, SessionReview } from '../../shared/types';
import type { CoachInsight } from '../../shared/types/insights';
import type { Goal, DrillRun } from '../../shared/types/drill';
import { attempt, summarizeAttempts } from '../../shared/utils/training';
import { duration, number } from './format';
export type { Goal } from '../../shared/types/drill';
export { completion, isReport } from '../../shared/utils/training';

export interface Drill {
  goal: Goal;
  insight?: CoachInsight;
  reason: string;
  evidence: BattleRecord[];
}

export function drillFromInsight(insight: CoachInsight): Drill {
  const { key, name, kind, title, instruction, target, reason, evidence } = insight;
  const mode = evidence[0]?.battleType || undefined;
  return { goal: { key, name, kind, title, instruction, target, mode }, reason, evidence, insight };
}

export function recommendation(review: SessionReview) {
  const items = review.insights;
  const pick = items?.find((i) => i.canTrain) ?? items?.[0];
  return pick ? drillFromInsight(pick) : null;
}

export function attemptLabel(b: BattleRecord, g: Goal) {
  const value = attempt(b, g);
  if (g.kind === 'opening') return value == null && b.survived ? 'Alive' : duration(value ?? 0);
  if (value == null) return '—';
  return g.kind === 'accuracy' || g.kind === 'penetration'
    ? number(Math.floor(value * 10) / 10) + '%'
    : number(value);
}

export function verdict(run: DrillRun) {
  const result = summarizeAttempts(run.battles, run.goal);
  if (!result || !run.finished) return '';
  const prior = run.reference;
  const passed = result.met >= 4;
  if (!passed && result.met + 5 - result.known >= 4) return 'Too few scored attempts to decide. Repeat the set.';
  if (prior && result.damage < prior.damage && (run.goal.kind !== 'damage' || passed)) {
    return 'Damage fell. Review a low-damage attempt before repeating.';
  }
  if (prior && result.assist < prior.assist && run.goal.kind !== 'assist') {
    return 'Assist fell. Check what changed in a low-assist battle.';
  }
  if (prior?.known && result.known && result.met * prior.known < prior.met * result.known)
    return 'You met the target less often than before. Review a miss and repeat.';
  if (prior?.known && result.known && result.met * prior.known === prior.met * result.known)
    return 'Same success rate as before. Try another set before raising the target.';
  return passed
    ? 'Five battles are a short test. Repeat to check consistency.'
    : 'Review one miss, then try the same target again.';
}

export function raiseTarget(goal: Goal): Goal | null {
  if (goal.kind === 'opening') return null;
  const ratio = goal.kind === 'accuracy' || goal.kind === 'penetration';
  const target = ratio ? Math.min(100, goal.target + 5) : Math.ceil(goal.target * 1.1);
  return target > goal.target && target <= 100000
    ? {
        ...goal,
        scenario: undefined,
        title: 'Raise the target',
        target,
        instruction: ratio
          ? 'Aim for a higher conversion rate. Check your damage after the set.'
          : 'Look for one more safe opportunity before changing positions. Check your other results after five battles.',
      }
    : null;
}

export function criterion(g: Goal) {
  if (g.kind === 'accuracy') return `Hit ${number(g.target)}% of shots · 5+ shots`;
  if (g.kind === 'penetration') return `Penetrate ${number(g.target)}% of hits · 4+ hits`;
  if (g.kind === 'damage' && g.target === 1) return 'Deal damage in 4 of 5 battles';
  return g.kind === 'opening'
    ? 'Stay alive for 2:00 or survive the battle'
    : `${number(g.target)}+ ${g.kind === 'assist' ? 'assisted damage' : 'damage'}`;
}
