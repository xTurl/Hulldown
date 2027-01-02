import { describe, expect, it } from 'vitest';
import type { BattleRecord, SessionReview } from '../shared/types';
import type { Goal, DrillRun } from '../shared/types/drill';
import {
  recommendation, starterDrill,
  criterion,
  completion,
  verdict,
  raiseTarget,
  attemptLabel,
} from '../renderer/utils/drill';
import { summarizeAttempts } from '../shared/utils/training';

const game = (data: Partial<BattleRecord> = {}) =>
  ({
    tankKey: 'tank',
    bonusType: 1,
    damage: 1000,
    assist: 300,
    result: 'loss',
    lifeTime: 118,
    duration: 301,
    survived: false,
    ...data,
  }) as BattleRecord;
const opener: Goal = {
  key: 'tank',
  name: 'Tank',
  title: 'Opening',
  instruction: 'Find cover.',
  kind: 'opening',
  target: 120,
};
describe('Local drills', () => {
  it('uses assistance for a scout starter drill and requires sufficient full reports', () => {
    const sample = { battles: 6, avgDamage: 1200, avgAssist: 1900 };
    expect(starterDrill(opener, 9, sample, 'lightTank')).toMatchObject({ kind: 'assist', target: 1900 });
    expect(starterDrill(opener, 9, sample, 'heavyTank')).toMatchObject({ kind: 'damage', target: 1200 });
    expect(starterDrill(opener, 10, sample, 'lightTank')).toBeNull();
    expect(starterDrill(opener, 9, { ...sample, avgAssist: 0 }, 'lightTank')).toBeNull();
  });

  it('does not invent a goal when the selection has no findings', () => {
    expect(recommendation({ insights: [] } as unknown as SessionReview)).toBeNull();
  });
  it('counts exactly two minutes and survives short games without assigning a missing lifetime', () => {
    expect(completion(game(), opener)).toBe(false);
    expect(completion(game({ lifeTime: 120 }), opener)).toBe(true);
    expect(completion(game({ survived: true, lifeTime: 0 }), opener)).toBe(true);
    expect(completion(game({ lifeTime: 0 }), opener)).toBeNull();
    expect(completion(game({ lifeTime: 302 }), opener)).toBeNull();
  });
  it('excludes estimates and battles outside the vehicle and mode', () => {
    for (const b of [
      game({ statsEstimated: true }),
      game({ source: 'wg' }),
      game({ source: 'dossier' }),
      game({ vehicleCount: 2, survived: true }),
      game({ bonusType: undefined }),
      game({ result: 'incomplete' }),
      game({ bonusType: 3 }),
      game({ tankKey: 'other' }),
    ]) {
      expect(completion(b, opener)).toBeNull();
    }
  });
  it('checks a single damage or assist condition independently of the battle outcome', () => {
    const damage: Goal = { ...opener, kind: 'damage', target: 1 };
    expect(criterion(damage)).toBe('Deal damage in 4 of 5 battles');
    expect(completion(game({ damage: 0 }), damage)).toBe(false);
    expect(completion(game({ damage: 25 }), damage)).toBe(true);
    expect(completion(game({ damage: 999 }), { ...damage, target: 1000 })).toBe(false);
    expect(completion(game(), { ...damage, target: 1000 })).toBe(true);
    expect(completion(game(), { ...damage, target: 300, kind: 'assist' })).toBe(true);
  });

  it('uses actual denominators, excludes artillery and rejects impossible counts', () => {
    const accuracy: Goal = { ...opener, kind: 'accuracy', target: 67 };
    const penetration: Goal = { ...opener, kind: 'penetration', target: 75 };
    const b = game({ shots: 6, hits: 4, pens: 3 });
    expect(completion(b, accuracy)).toBe(false);
    expect(attemptLabel(b, accuracy)).toBe('66.6%');
    expect(completion(b, penetration)).toBe(true);
    for (const patch of [{ tankType: 'SPG' }, { shots: 3 }, { pens: 5 }]) {
      expect(completion({ ...b, ...patch }, accuracy)).toBeNull();
      expect(completion({ ...b, ...patch }, penetration)).toBeNull();
    }
    expect(completion({ ...b, shots: 4 }, accuracy)).toBeNull();
    expect(completion({ ...b, hits: 3 }, penetration)).toBeNull();
    expect(raiseTarget({ ...accuracy, target: 100 })).toBeNull();
    expect(raiseTarget({ ...penetration, target: 98 })?.target).toBe(100);
  });

  it('distinguishes missing attempts, passing and a cost to contribution', () => {
    const battles = [121, 119, 122, 123, 124].map((lifeTime) => game({ lifeTime, playedAt: lifeTime }));
    const reference = summarizeAttempts(battles, opener)!;
    const run: DrillRun = { id: 1, battles, goal: opener, since: 1, finished: 999, reference };
    expect(reference).toMatchObject({ met: 4, known: 5, count: 5, damage: 1000, assist: 300 });
    expect(verdict(run)).toContain('Same success rate');
    expect(verdict({ ...run, reference: { ...reference, met: 5 } })).toContain('less often');
    expect(verdict({ ...run, reference: { ...reference, met: 2 } })).toContain('short test');
    expect(verdict({ ...run, reference: { ...reference, damage: 2000 } })).toContain('Damage fell');
    expect(verdict({ ...run, reference: { ...reference, assist: 500 } })).toContain('Assist fell');
    expect(verdict({ ...run, battles: [...battles.slice(0, 4), game({ lifeTime: 0 })] })).toContain('Too few');
  });
});
