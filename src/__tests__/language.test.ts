import { afterEach, describe, expect, it, vi } from 'vitest';
import { language, localizedError, noun, tr } from '../renderer/i18n';
import { ratedBattles } from '../renderer/components/trend-values';
import { battleCoachHint, battleStatus, battleTimes, hasBattleCoach } from '../renderer/utils/battleStatus';
import { date, fixed } from '../renderer/utils/format';
import { tutorials } from '../renderer/data/tutorials';
import { scanSummary } from '../renderer/stores/scan-summary';
import { canReadBattleMap } from '../shared/utils/training';
import type { BattleRecord } from '../shared/types';

afterEach(() => {
  language.value = 'en';
  vi.unstubAllGlobals();
});

describe('language selection', () => {
  it('switches labels, counts and dates immediately and saves only the language code', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    vi.stubGlobal('document', { documentElement: { lang: 'en' } });
    const day = new Date(2026, 11, 23);
    expect(date.format(day)).toContain('Dec');
    language.value = 'pl';
    expect(document.documentElement.lang).toBe('pl');
    expect(setItem).toHaveBeenCalledWith('hd-language', 'pl');
    expect(date.format(day)).toContain('gru');
    expect(fixed(52.55, 2)).toBe('52,55');
    expect([1, 2, 5, 12, 22].map(n => noun(n, 'battle'))).toEqual(['bitwa', 'bitwy', 'bitew', 'bitew', 'bitwy']);
    expect(tr('Battle log')).toBe('Dziennik bitew');
    expect(tr('toString')).toBe('toString');
    expect(tr('Unknown source')).toBe('Unknown source');
    expect(localizedError('Failed to load tank list: connection reset')).toBe('Nie udało się wczytać listy czołgów · connection reset');
    expect(scanSummary({ added: 2, skipped: 0, pending: 1, backfilled: 3, errors: 0 })).toBe('Dodano 2 (oczekuje 1) · Zaktualizowano 3');
    language.value = 'en';
    expect(tr('Battle log')).toBe('Battle log');
    expect(noun(2, 'battle')).toBe('battles');
    expect(date.format(day)).toContain('Dec');
  });

  it('distinguishes the battles used for a rating from the WG account count in Polish', () => {
    language.value = 'pl';
    expect(ratedBattles(9255, 9250)).toBe('9255 bitew w obliczeniach · 9250 na koncie WG');
    expect(ratedBattles(2, 1)).toBe('2 bitwy w obliczeniach · 1 na koncie WG');
    expect(ratedBattles(1, 0)).toBe('1 bitwa w obliczeniach · 0 na koncie WG');
  });

  it('includes localized titles, headings and bodies for each built-in guide', () => {
    language.value = 'pl';
    for (const guide of tutorials) {
      for (const copy of [guide.title, guide.subtitle, ...guide.sections.flatMap(s => [s.heading, s.body])]) {
        expect(tr(copy), copy).not.toBe(copy);
      }
    }
  });
});

describe('battle log', () => {
  const b = { duration: 522, lifeTime: 328, playedAt: 0, result: 'win' } as BattleRecord;
  it('offers the coach only for single-vehicle Random Battle results', () => {
    const random = { ...b, bonusType: 1, source: 'replay' as const };
    expect(hasBattleCoach(random)).toBe(true);
    expect(hasBattleCoach({ ...random, source: 'report' })).toBe(true);
    expect(hasBattleCoach({ ...random, result: 'incomplete' })).toBe(false);
    expect(hasBattleCoach({ ...random, statsEstimated: true })).toBe(false);
    expect(hasBattleCoach({ ...random, source: 'wg' })).toBe(false);
    expect(hasBattleCoach({ ...random, bonusType: 27 })).toBe(false);
    expect(hasBattleCoach({ ...random, vehicleCount: 2 })).toBe(false);
    language.value = 'pl';
    expect(tr('Statistics')).toBe('Statystyki');
    expect(tr('Coach report for {0}', 'Outpost')).toBe('Raport trenera · Outpost');
  });
  it('requires a full personal result with reliable timing before opening a recording', () => {
    const report = { ...b, bonusType: 1, source: 'report' as const, abandoned: true };
    expect(canReadBattleMap(report)).toBe(true);
    expect(canReadBattleMap({ ...report, source: 'replay' })).toBe(true);
    for (const change of [
      { lifeTime: 0 }, { lifeTime: b.duration + 1 }, { result: 'incomplete' },
      { source: 'wg' }, { source: 'dossier' }, { statsEstimated: true }, { source: undefined },
      { vehicleCount: 2 }, { bonusType: 27 },
    ] as const) expect(canReadBattleMap({ ...report, ...change })).toBe(false);
  });

  it('explains why the coach is unavailable and accepts full garage reports after an early exit', () => {
    const random = { ...b, bonusType: 1, abandoned: true };
    const hint = (changes: Partial<BattleRecord>, now = 300_000) => tr(battleCoachHint({ ...random, ...changes }, now));
    expect(hint({ source: 'report' })).toBe('Coach report');
    language.value = 'pl';
    expect(hint({ source: 'report' })).toBe('Raport trenera');
    for (const source of ['dossier', 'wg'] as const) expect(hint({ source })).toContain('z liczników czołgu');
    expect(hint({ statsEstimated: true })).toContain('z liczników czołgu');
    expect(hint({ result: 'incomplete' })).toContain('Czekamy');
    expect(hint({ result: 'incomplete' }, 1_800_000)).toContain('ani w powtórce, ani w garażu');
    expect(hint({ bonusType: undefined })).toContain('ustalić trybu');
    expect(hint({ bonusType: 27 })).toContain('tylko bitwy losowe');
    expect(hint({ bonusType: 27, vehicleCount: 2 })).toContain('kilku pojazdów');
  });
  it('keeps unknown durations and counter estimates distinct from recorded times', () => {
    expect(battleTimes(b)).toBe('5:28 / 8:42');
    expect(battleTimes({ ...b, lifeTime: 600 })).toBe('— / 8:42');
    expect(battleTimes({ ...b, lifeTime: 0 })).toBe('— / 8:42');
    expect(battleTimes({ ...b, duration: 0 })).toBe('—');
    expect(battleTimes({ ...b, statsEstimated: true })).toBe('—');
    expect(battleTimes({ ...b, result: 'incomplete' })).toBe('—');
  });

  it('distinguishes vehicle deltas, estimates and upper bounds in the same column', () => {
    const estimated = { ...b, statsEstimated: true };
    const localDetails = { lifeTime: 121, lifeSource: 'log' as const, durationLimit: 361 };
    expect(battleTimes({ ...estimated, localDetails })).toBe('~2:01 / ≤6:01');
    expect(battleTimes({ ...estimated, localDetails: { lifeTime: 119, lifeSource: 'dossier', duration: 300 } })).toBe('1:59 / ~5:00');
    expect(battleTimes({ ...estimated, localDetails: { duration: 510 } })).toBe('— / ~8:30');
    expect(battleTimes({ ...b, result: 'incomplete', localDetails: { lifeTime: 120, lifeSource: 'log' } })).toBe('~2:00 / —');
    expect(battleTimes({ ...b, localDetails })).toBe('5:28 / 8:42');
    language.value = 'pl';
    expect(tr('Gross credits')).toBe('Kredyty brutto');
  });

  it('separates recent gaps, older missing reports and aggregate evidence', () => {
    const missing = { ...b, result: 'incomplete' as const };
    expect(battleStatus(missing, 300_000)).toBe('Pending');
    expect(battleStatus(missing, 1_800_000)).toBe('No report');
    const counterGroup = { source: 'wg' as const, count: 2, first: 0, last: 1, included: false, wins: 1,
      losses: 1, draws: 0, kills: 2, damage: 900, assist: 10 };
    expect(battleStatus({ ...missing, counterGroup }, 1_800_000)).toBe('Group only');
    expect(battleCoachHint({ ...missing, counterGroup, bonusType: 1 }, 300_000)).toContain('several battles');
  });
});
