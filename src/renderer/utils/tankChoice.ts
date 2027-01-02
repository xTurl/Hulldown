import type { ReplayTankStat } from '../../shared/types';

export const goals = { credits: 'Earn credits', wn8: 'WN8', practice: 'Practise', stable: 'Consistent results', marks: 'Gun marks' };
export type Aim = keyof typeof goals;

export function tankChoices(rows: ReplayTankStat[], goal: Aim, garage?: Set<number> | null) {
  return rows.flatMap(tank => {
    const p = tank.practice;
    if (!p || tank.battles < 5 || !tank.tankId || (garage && !garage.has(tank.tankId))) return [];
    function pick(score: number, label: string, a = 0, b = 0) {
      return [{ tank, score, label, a, b }];
    }
    switch (goal) {
      case 'credits': return p.timed >= 5 && p.hourly != null && p.hourly > 0
        ? pick(p.hourly, 'Net credits per hour of battle time · {0} timed reports', p.timed) : [];
      case 'wn8': return tank.hasExpectedValues && tank.wn8 != null
        ? pick(tank.wn8, 'WN8 from your results relative to vehicle expectations.') : [];
      case 'stable': return p.variation == null ? [] : pick(-p.variation, 'Relative spread in damage plus assistance. Average {0}.', p.combined);
      case 'marks': return (p.tier ?? 0) >= 5 && p.marks >= 0 && p.marks < 3
        ? pick(p.marks, 'Best recorded gun marks · {0}. Average damage plus assistance · {1}.', p.marks, p.combined) : [];
      case 'practice': {
        const issues: [number, number, string][] = [
          [p.early, p.clocks, 'Destroyed before 2:00'], [p.zero, tank.battles, 'No damage or assistance'],
          [p.poorPen, p.eligiblePen, 'Fewer than half of hits penetrated'],
        ];
        const top = issues.filter(([count, n]) => n >= 5 && n * 3 >= tank.battles * 2 && count >= 2 && count * 4 >= n)
          .sort(([x, n], [y, m]) => y / m - x / n)[0];
        return top ? pick(top[0] / top[1], top[2], top[0], top[1]) : [];
      }
    }
  }).sort((a, b) => b.score - a.score || (goal === 'marks' ? b.b - a.b : 0) || b.tank.battles - a.tank.battles)
    .slice(0, 3);
}
