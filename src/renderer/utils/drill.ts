import type { BattleRecord, SessionReview, TrainingStats } from '../../shared/types';
import type { CoachInsight } from '../../shared/types/insights';
import type { Goal, DrillRun, Reference } from '../../shared/types/drill';
import { attempt, summarizeAttempts } from '../../shared/utils/training';
import { noun, tr } from '../i18n';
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

export function starterDrill(goal: Goal, starts: number, recent: Pick<TrainingStats, 'battles' | 'avgDamage' | 'avgAssist'>, type?: string): Goal | null {
  if (recent.battles < 4 || recent.battles * 3 < starts * 2) return null;
  const { key, name } = goal;
  const light = type === 'lightTank';
  const target = light ? recent.avgAssist : recent.avgDamage;
  if (target <= 1) return null;
  return light ? {
    key, name, target, title: 'Set up allied shots', kind: 'assist',
    instruction: 'Before lighting or tracking a target, check that an ally has a clear shot at it.',
  } : {
    key, name, target, title: 'Practise consistent damage', kind: 'damage',
    instruction: 'Before moving, look for a second firing lane. Try to match your recent damage in four battles.',
  };
}

export function recommendation(review: SessionReview) {
  const items = review.insights;
  const pick = items?.find((i) => i.canTrain) ?? items?.[0];
  return pick ? drillFromInsight(pick) : null;
}

export function attemptLabel(b: BattleRecord, g: Goal) {
  const value = attempt(b, g);
  if (g.kind === 'opening') return value == null && b.survived ? tr('Alive') : duration(value ?? 0);
  if (value == null) return '—';
  return g.kind === 'accuracy' || g.kind === 'penetration'
    ? number(Math.floor(value * 10) / 10) + '%'
    : number(value);
}

export function priorScore({ met, known, count }: Pick<Reference, 'met' | 'known' | 'count'>) {
  let score: string;
  if (!known) score = tr('No scored attempts');
  else if (known === 1) score = tr(met ? 'Target met in the only scored battle' : 'Target missed in the only scored battle');
  else score = tr('Target met in {0} of {1} scored battles', met, known);
  return known < count ? `${score} · ${count} ${noun(count, 'report')}` : score;
}

export function verdict(run: DrillRun) {
  const result = summarizeAttempts(run.battles, run.goal);
  if (!result || !run.finished) return '';
  const prior = run.reference;
  const passed = result.met >= 4;
  if (!passed && result.met + 5 - result.known >= 4) return 'Too few scored attempts to decide. Repeat the set.';
  if (prior && result.damage < prior.damage && (run.goal.kind !== 'damage' || passed)) {
    return tr('Damage fell by {0} per battle. Try the same target before raising it.', number(prior.damage - result.damage));
  }
  if (prior && result.assist < prior.assist && run.goal.kind !== 'assist') {
    return tr('Assist fell by {0} per battle. Spot or track targets your allies can hit.', number(prior.assist - result.assist));
  }
  if (prior?.known && result.known && result.met * prior.known < prior.met * result.known)
    return 'You met the target less often than before. Keep the same target for the next set.';
  if (prior?.known && result.known && result.met * prior.known === prior.met * result.known)
    return 'Same success rate as before. Try another set before raising the target.';
  return passed
    ? 'Five battles are a short test. Repeat to check consistency.'
    : 'Repeat the set with the same target.';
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
  if (g.kind === 'accuracy') return tr('Hit {0}% of shots · 5+ shots', number(g.target));
  if (g.kind === 'penetration') return tr('Penetrate {0}% of hits · 4+ hits', number(g.target));
  if (g.kind === 'damage' && g.target === 1) return tr('Deal damage in 4 of 5 battles');
  return g.kind === 'opening'
    ? tr('Stay alive for 2:00 or survive the battle')
    : `${number(g.target)}+ ${tr(g.kind === 'assist' ? 'assisted damage' : 'damage')}`;
}
