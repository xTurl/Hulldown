import { afterEach, describe, expect, it, vi } from 'vitest';
import { language, localizedError, mapLabel, noun, tr } from '../renderer/i18n';
import { ratedBattles } from '../renderer/components/trend-values';
import { battleCoachHint, battleStatus, battleTimes, hasBattleCoach } from '../renderer/utils/battleStatus';
import { date, fixed } from '../renderer/utils/format';
import { shotLossAdvice, tacticalAdvice } from '../renderer/utils/replay-advice';
import { priorScore } from '../renderer/utils/drill';
import { shotDescription, shotEffectLabel, shotOutcomeLabel, withAmmo, zeroHitDescription } from '../renderer/utils/shot-effects';
import { tutorials } from '../renderer/data/tutorials';
import { scanSummary } from '../renderer/stores/scan-summary';
import { canReadBattleMap, canReadRecordingEvents } from '../shared/utils/training';
import type { BattleRecord } from '../shared/types';

afterEach(() => {
  language.value = 'en';
  vi.unstubAllGlobals();
});

describe('language selection', () => {
  it('distinguishes a fast first loss from a delayed hit after staying still', () => {
    const shot = { time: 12, x: .5, y: .5, bearing: 0, lost: 500, moved: 0, firstLossDelay: 2, lossDelay: 3 };
    expect(shotLossAdvice(shot)).toContain('reverse');
    expect(shotLossAdvice({ ...shot, moved: 6 })).not.toContain('reverse');
    expect(shotLossAdvice({ ...shot, firstLossDelay: .2 })).toContain('before you fired');
    expect(shotLossAdvice({ ...shot, lostAtFire: 50, lost: 0 })).toContain('before you fired');
    language.value = 'pl';
    expect(shotLossAdvice({ ...shot, firstLossDelay: .2 })).toContain('przed strzał');
    const event = { kind: 'flank', time: 25, index: 0, exchange: { dealt: 900, lost: 400 } } as const;
    expect(tacticalAdvice(event)).toContain('900 uszkodzeń');
    expect(tacticalAdvice({ ...event, alone: true })).toContain('Zostałeś sam');
    expect(tr('You lost {0} HP at the same time as this shot.', 440)).toContain('straciłeś 440 HP');
  });
  it('uses the game map labels for the selected language without translating arbitrary replay strings', () => {
    language.value = 'pl';
    expect(['Mines', 'Kopalnia', 'Abbey', 'Live Oaks', 'Fisherman’s Bay', 'Steppes', 'Serene Coast'].map(mapLabel))
      .toEqual(['Kopalnie', 'Kopalnie', 'Klasztor', 'Dębina', 'Zatoka rybacka', 'Step', 'Cichy Brzeg']);
    expect(['Region Enska', 'Ensk Region', 'Ensk'].map(mapLabel)).toEqual(['Region Enska', 'Region Enska', 'Ensk']);
    expect(mapLabel('Glacier: Night')).toBe('Lodowiec: Noc');
    expect(['Lakeville', 'Redshire', 'Damage', 'Test map', 'constructor', ''].map(mapLabel))
      .toEqual(['Lakeville', 'Redshire', 'Damage', 'Test map', 'constructor', '']);
    language.value = 'en';
    expect(mapLabel('Lodowiec: Noc')).toBe('Glacier: Night');
    expect(['Region Enska', 'Zatoka rybacka', 'Granica imperium'].map(mapLabel))
      .toEqual(['Ensk Region', "Fisherman's Bay", "Empire's Border"]);
    expect(['Kopalnie', 'Klasztor', 'Live Oaks', 'Cichy Brzeg'].map(mapLabel))
      .toEqual(['Mines', 'Abbey', 'Live Oaks', 'Serene Coast']);
  });
  it('compares only scored attempts and shows the full sample separately when it differs', () => {
    const previous = { met: 5, known: 30, count: 30 };
    expect(priorScore(previous)).toBe('Target met in 5 of 30 scored battles');
    expect(priorScore({ met: 1, known: 1, count: 2 })).toBe('Target met in the only scored battle · 2 reports');
    expect(priorScore({ met: 0, known: 0, count: 1 })).toBe('No scored attempts · 1 report');
    language.value = 'pl';
    expect(priorScore(previous)).toBe('Cel osiągnięty w 5 z 30 ocenionych bitew');
    expect(priorScore({ met: 0, known: 1, count: 1 })).toBe('Cel nieosiągnięty w jedynej ocenionej bitwie');
    expect(priorScore({ met: 1, known: 2, count: 3 })).toBe('Cel osiągnięty w 1 z 2 ocenionych bitew · 3 raporty');
    expect(priorScore({ met: 0, known: 0, count: 12 })).toBe('Brak ocenionych prób · 12 raportów');
  });
  it('translates zero-damage explanations without changing the model or the HP amount', () => {
    language.value = 'pl';
    const tank = { name: 'IS-7', dealt: 0 };
    expect(shotDescription({ ...tank, effects: ['ricochet'] })).toBe('Trafienie w IS-7 za 0 HP · Rykoszet');
    expect(withAmmo(shotDescription(tank), 'HEAT')).toBe('Trafienie w IS-7 za 0 HP · HEAT');
    expect(withAmmo('Strzał nr 1')).toBe('Strzał nr 1');
    expect(tr('Armor-piercing composite rigid shell')).toBe('Pocisk podkalibrowy');
    expect(zeroHitDescription({ time: 2, attacker: tank, effects: ['blocked', 'trackHit'] }))
      .toBe('IS-7 · 0 HP · Brak przebicia · Trafienie w gąsienicę');
    expect(shotEffectLabel({ ...tank, effects: ['blocked', 'trackDamaged'] })).toBe('Brak przebicia · Uszkodzona gąsienica');
    expect(shotEffectLabel({ ...tank, effects: ['trackHit'] })).toBe('Trafienie w gąsienicę');
    expect(shotEffectLabel({ ...tank, dealt: 10, effects: ['blocked'] })).toBeUndefined();
    language.value = 'en';
    expect(shotDescription({ ...tank, effects: ['blocked'] })).toBe('Hit IS-7 for 0 HP · No penetration');
    expect(shotDescription(tank)).toBe('Hit IS-7 for 0 HP');
    expect(zeroHitDescription({ time: 2, attacker: tank, effects: ['ricochet'] })).toBe('IS-7 · 0 HP · Ricochet');
  });
  it('distinguishes confirmed misses, surface impacts and unknown shot outcomes in both languages', () => {
    const outcomes = ['ground', 'obstacle', 'stone', 'water', 'miss', undefined] as const;
    language.value = 'pl';
    expect(outcomes.map(shotOutcomeLabel)).toEqual([
      'Trafienie w ziemię', 'Trafienie w przeszkodę', 'Trafienie w kamień', 'Trafienie w wodę', 'Pudło', 'Wynik nieznany',
    ]);
    language.value = 'en';
    expect(outcomes.map(shotOutcomeLabel)).toEqual([
      'Hit the ground', 'Hit an obstacle', 'Hit a stone surface', 'Hit water', 'Miss', 'Unknown shot outcome',
    ]);
  });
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
  it('allows recorded event playback after an early exit without unlocking the coach or scoring the battle', () => {
    const partial = { ...b, bonusType: 1, arenaId: 'partial_recording', result: 'incomplete' as const };
    expect(canReadRecordingEvents(partial)).toBe(true);
    expect(canReadRecordingEvents({ ...partial, result: 'win', source: 'dossier', statsEstimated: true })).toBe(true);
    expect(canReadRecordingEvents({ ...partial, bonusType: 27 })).toBe(false);
    expect(canReadRecordingEvents({ ...partial, arenaId: '123' })).toBe(false);
    expect(canReadBattleMap(partial)).toBe(false);
    expect(hasBattleCoach(partial)).toBe(false);
  });

  it('requires a full personal result with reliable timing before opening a battle map', () => {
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
