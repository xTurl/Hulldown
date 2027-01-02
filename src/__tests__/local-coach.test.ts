import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleRecord } from '../shared/types';
import { DAY } from '../shared/utils/time';
import * as repo from '../main/services/repos/battles-repo';
import { getLocalBattleDebrief, getLocalTankTips, getLocalWeeklyReport } from '../main/coach/local-coach';

vi.mock('../main/services/repos/battles-repo', () => ({
  getReplayEvidence: vi.fn(() => new Map()),
  getBattlesInWindow: vi.fn(), getPreviousReports: vi.fn(), getBattleByArenaId: vi.fn(),
}));

const now = new Date(2026, 2, 31, 16, 5);
const today = now.getTime();
const start = new Date(2026, 2, 25).getTime();
const previous = new Date(2026, 2, 18).getTime();
function battle(changes: Partial<BattleRecord> = {}): BattleRecord {
  return {
    id: 1, accountId: 7, arenaId: '42', playedAt: today, tankId: 77, bonusType: 1, source: 'report',
    tankKey: 'P1', tankType: 'heavyTank', tankName: 'Demo tank', mapName: 'Steppes', battleType: 'Standard',
    result: 'win', damage: 1500, assist: 200, kills: 1, shots: 8, hits: 7, pens: 6, spotted: 0,
    xp: 0, credits: 0, survived: true, duration: 540, droppedCapture: 0, damageReceived: 0, damageBlocked: 0,
    repairCost: 0, netCredits: 0, markOfMastery: 0, marksOnGun: 0, lifeTime: 540,
    achievements: [], abandoned: true, statsEstimated: false, ...changes,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network request'); }));
  vi.mocked(repo.getPreviousReports).mockReturnValue([]);
  vi.mocked(repo.getBattlesInWindow).mockReturnValue([]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('local coach', () => {
  it('judges light tanks by damage plus assistance in battle, tank and weekly comparisons', () => {
    const high = battle({ tankType: 'lightTank', damage: 832, assist: 7715, playedAt: start });
    const low = battle({ tankType: 'lightTank', damage: 1605, assist: 3346, playedAt: previous });
    const baseline = Array(5).fill(low), current = Array(5).fill(high);
    vi.mocked(repo.getPreviousReports).mockReturnValue(baseline);
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(high);
    const report = getLocalBattleDebrief(7, '42');
    expect(report.wentWell).toContain(report.comparison);
    expect(report.comparison).toContain('combined damage and assistance');
    vi.mocked(repo.getPreviousReports).mockReturnValue(current);
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(low);
    const reverse = getLocalBattleDebrief(7, '42');
    expect(reverse.wentWrong).toContain(reverse.comparison);
    vi.mocked(repo.getPreviousReports).mockReturnValue([...current, ...baseline]);
    expect(getLocalTankTips(7, 77)?.strengths[0]).toContain('Highest assistance');
    vi.mocked(repo.getBattlesInWindow).mockReturnValue([...current, ...baseline]);
    const weekly = getLocalWeeklyReport(7, now)?.focusTanks[0];
    expect(weekly?.tankKey).toBe(high.tankKey);
    expect(weekly?.reason).toContain('assistance');
  });

  it('shows a garage comparison without inventing a position, and acts on verified shooting totals', () => {
    vi.mocked(repo.getPreviousReports).mockReturnValue(Array(5).fill(battle({ damage: 1900 })));
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle({ source: 'report', shots: 7, hits: 6, pens: 6 }));
    const report = getLocalBattleDebrief(7, '42', 'EU');
    expect(report.comparison).toContain('-400 damage');
    expect(report.lesson).toBeUndefined();
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle({ source: 'report', shots: 7, hits: 6, pens: 1 }));
    const diagnostic = getLocalBattleDebrief(7, '42', 'EU');
    expect(diagnostic.lesson?.focus).toContain('1 of 6');
    expect(diagnostic.lesson?.next).toContain('penetration marker');
  });
  it('explains the Sand River result directly, even with no previous games', () => {
    const b = battle({ mapName: 'Sand River', kills: 1, shots: 10, hits: 8, pens: 5 });
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(b);
    const report = getLocalBattleDebrief(7, '42', 'EU', 'pl');
    expect(report.shooting).toEqual([
      { kind: 'accuracy', count: 8, total: 10, battles: 1, excluded: 0 },
      { kind: 'penetration', count: 5, total: 8, battles: 1, excluded: 0 },
    ]);
    expect(report.tips[0]).toContain('trafienia · 2');
    expect(report.tips[0]).toContain('bez przebicia · 3');
    vi.mocked(repo.getPreviousReports).mockReturnValue([b]);
    vi.mocked(repo.getBattlesInWindow).mockReturnValue([b]);
    for (const language of ['pl', 'en'] as const) {
      const tips = [
        ...getLocalBattleDebrief(7, '42', 'EU', language).tips,
        ...getLocalTankTips(7, 77, 'EU', language)!.tips,
        getLocalWeeklyReport(7, now, 'EU', language)!.oneThingToFix,
      ];
      for (const tip of tips) {
        expect(tip).toMatch(/\d/);
        expect(tip).not.toMatch(/obejrzyj|powtórk|przejrzyj|replay|revisit|\?/i);
      }
    }
  });

  it('uses pooled earlier counters, selects the larger gap and keeps a one-off result out of patterns', () => {
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle({ shots: 10, hits: 7, pens: 4 }));
    const before = [
      ...Array(4).fill(battle({ shots: 5, hits: 4, pens: 4 })),
      battle({ shots: 20, hits: 19, pens: 18 }),
      battle({ battleType: 'Assault' }), battle({ playedAt: today - 91 * DAY }),
      battle({ statsEstimated: true }), battle({ source: 'dossier' }),
    ];
    vi.mocked(repo.getPreviousReports).mockReturnValue(before);
    const report = getLocalBattleDebrief(7, '42', 'EU', 'pl');
    expect(report.shooting?.[0].previous).toEqual({ percent: 87.5, battles: 5 });
    expect(report.shooting?.[1].previous).toEqual({ percent: 3400 / 35, battles: 5 });
    expect(report.tips[0]).toContain('40 pkt proc.');
    expect(report.tips[0]).toContain('wskaźnik penetracji');
    expect(report.wentWrong).toEqual([]);
    vi.mocked(repo.getPreviousReports).mockReturnValue(before.slice(1));
    expect(getLocalBattleDebrief(7, '42').shooting?.some(r => r.previous)).toBe(false);
  });

  it('recognises a gain at the 12 point threshold without prescribing a correction', () => {
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle({ shots: 10, hits: 8, pens: 8 }));
    vi.mocked(repo.getPreviousReports).mockReturnValue(Array(5).fill(battle({ shots: 25, hits: 17, pens: 17 })));
    const report = getLocalBattleDebrief(7, '42', 'EU', 'pl');
    expect(report.tips).toEqual(['Celność była o 12 pkt proc. wyższa niż wcześniej.']);
  });

  it('compares the highlight only with other usable battles of the same variant and mode', () => {
    const reference = Array.from({ length: 5 }, () => battle({ shots: 8, hits: 6, pens: 5 }));
    const high = battle({ damage: 3900, shots: 15, hits: 13, pens: 11 });
    const rows = [high, battle({ battleType: 'Assault' }), battle({ tankKey: 'P2' }), ...reference,
      battle({ shots: 0, hits: 0, pens: 0 }), battle({ statsEstimated: true, damage: 5000 })];
    vi.mocked(repo.getPreviousReports).mockReturnValue(rows);
    const result = getLocalTankTips(7, 77)!;
    expect(result.strengths[1]).toContain('15 shots and 11 penetrations');
    expect(result.strengths[1]).toContain('other 5 comparable battles averaged 8 shots and 5 penetrations');
    vi.mocked(repo.getPreviousReports).mockReturnValue(rows.slice(0, 7));
    expect(getLocalTankTips(7, 77)?.strengths).toHaveLength(1);
  });

  it('keeps independent denominators and skips a rate with too little coverage', () => {
    const games = [
      battle({ shots: 5, hits: 3, pens: 3 }), battle({ shots: 15, hits: 10, pens: 8 }),
      battle({ shots: 4, hits: 4, pens: 3 }),
    ];
    vi.mocked(repo.getPreviousReports).mockReturnValue(games);
    const result = getLocalTankTips(7, 77)!;
    expect(result.shooting).toEqual([
      { kind: 'accuracy', count: 13, total: 20, battles: 2, excluded: 1 },
      { kind: 'penetration', count: 11, total: 14, battles: 2, excluded: 1 },
    ]);
    expect(result.tips[0]).not.toContain('Hits without penetration');
    vi.mocked(repo.getPreviousReports).mockReturnValue([...games, battle({ hits: 100 })]);
    expect(getLocalTankTips(7, 77)?.shooting).toEqual([]);
  });

  it('reports assistance, perfect shooting and zero contribution without inferring a position', () => {
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle({ damage: 0, assist: 900, shots: 0, hits: 0, pens: 0, kills: 0 }));
    const scout = getLocalBattleDebrief(7, '42', 'EU', 'pl');
    expect(scout.shooting).toEqual([]);
    expect(scout.tips[0]).toContain('900');
    expect(scout.tips[0]).toContain('100%');
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle({ shots: 6, hits: 6, pens: 6 }));
    expect(getLocalBattleDebrief(7, '42').tips).toEqual(['All 6 shots penetrated.']);
    vi.mocked(repo.getPreviousReports).mockReturnValue([battle({ assist: 0, damage: 0, hits: 0, pens: 0 })]);
    const tip = getLocalTankTips(7, 77, 'EU', 'pl')!.tips[0];
    expect(tip).toContain('Brak zadanych uszkodzeń');
    expect(tip).not.toMatch(/NaN|Infinity|%/);
  });

  it('renders Polish reports without changing player-provided names or English output', () => {
    const b = battle({ tankName: 'Damage {2}', lifeTime: 45, survived: false });
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(b);
    vi.mocked(repo.getPreviousReports).mockReturnValue([b]);
    vi.mocked(repo.getBattlesInWindow).mockReturnValue([b]);
    const pl = getLocalBattleDebrief(7, '42', 'EU', 'pl');
    expect(pl.summary).toContain('Damage {2} na mapie Step · wygrana');
    expect(pl.wentWrong.join(' ')).toContain('45 s');
    expect(getLocalTankTips(7, 77, 'EU', 'pl')?.summary).toContain('bitwy losowe 1');
    expect(getLocalWeeklyReport(7, now, 'EU', 'pl')?.summary).toContain('zwycięstwa 1');
    expect(getLocalBattleDebrief(7, '42', 'EU').summary).toContain('Damage {2} on Steppes · win');
  });

  it('uses seven local days and reads again after a scan, including late reports', () => {
    vi.mocked(repo.getBattlesInWindow).mockReturnValue([
      battle({ playedAt: start - 1 }), battle({ bonusType: 2 }), battle({ bonusType: undefined }),
      battle({ result: 'incomplete' }), battle({ statsEstimated: true }), battle({ source: 'wg' }),
      battle({ source: 'dossier' }),
    ]);
    expect(getLocalWeeklyReport(7)).toBeNull();
    expect(repo.getBattlesInWindow).toHaveBeenCalledWith(7, previous - 1, today, undefined);
    vi.mocked(repo.getBattlesInWindow).mockReturnValue([battle({ playedAt: start })]);
    const report = getLocalWeeklyReport(7)!;
    expect(report.periodStartMs).toBe(start);
    expect(report.periodEndMs).toBe(today);
    expect(report.summary).toContain('1 random battle');
    expect(report.model).toBe('local-v1');
    expect(report.highlightBattle?.arenaId).toBe('42');
    expect(report.mapPlaybook).toEqual([]);
    expect(report.focusTanks).toEqual([]);
    expect(report.commonMistakes).toEqual([]);
  });

  it('compares only the same tank with five or more reports in each week', () => {
    const rows = Array.from({ length: 5 }, (_, i) => [
      battle({ playedAt: previous + i, damage: 1000 }),
      battle({ damage: 1500, playedAt: start + i, arenaId: String(i) }),
      battle({ tankKey: 'other', damage: 3000, playedAt: previous + i }),
    ]).flat();
    vi.mocked(repo.getBattlesInWindow).mockReturnValue(rows);
    expect(getLocalWeeklyReport(7)?.focusTanks).toMatchObject([{ delta: '+500 dmg' }]);
    expect(getLocalWeeklyReport(7)?.mapPlaybook).toMatchObject([{ mapName: 'Steppes', winRate: 100 }]);
    vi.mocked(repo.getBattlesInWindow).mockReturnValue(rows.slice(1));
    expect(getLocalWeeklyReport(7)?.focusTanks).toEqual([]);
  });

  it('explains repeated early deaths and ignores invalid or missing lifetimes', () => {
    const rows = [0, 60, 110, 30, 120].map(lifeTime => battle({ survived: false, lifeTime }));
    rows.push(battle({ survived: false, lifeTime: 65, duration: 40 }));
    rows.push(battle({ survived: true, lifeTime: 75, duration: 75 }));
    vi.mocked(repo.getBattlesInWindow).mockReturnValue(rows);
    const report = getLocalWeeklyReport(7)!;
    expect(report.commonMistakes).toHaveLength(1);
    expect(report.commonMistakes[0].evidence).toContain('3 of ');
    expect(report.oneThingToFix).toContain('cover');
  });

  it('compares the selected battle with earlier games only, using the active account and tank key', () => {
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle({ pens: 1, hits: 7 }));
    vi.mocked(repo.getPreviousReports).mockReturnValue(Array(5).fill(battle({ damage: 1900 })));
    const debrief = getLocalBattleDebrief(7, '42');
    expect(repo.getBattleByArenaId).toHaveBeenCalledWith(7, '42', undefined);
    expect(repo.getPreviousReports).toHaveBeenCalledWith(7, 'P1', today, 30, 'Standard', undefined);
    expect(debrief.wentWrong.join(' ')).toContain('-400 damage');
    expect(debrief.wentWrong.join(' ')).toContain('1 of 7');
    expect(debrief.tips[0]).toContain('penetration marker');
    expect(debrief.wentWell.join(' ')).toContain('1,700');
  });

  it('never interprets a missing, pending or estimated result', () => {
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(null);
    expect(() => getLocalBattleDebrief(7, '42')).toThrow('not found');
    for (const row of [battle({ result: 'incomplete' }), battle({ statsEstimated: true })]) {
      vi.mocked(repo.getBattleByArenaId).mockReturnValue(row);
      expect(() => getLocalBattleDebrief(7, '42')).toThrow('complete battle result');
    }
    expect(repo.getPreviousReports).not.toHaveBeenCalled();
  });

  it.each([{ bonusType: 4 }, { bonusType: undefined }, { vehicleCount: 2 },
    { source: 'wg' as const }, { source: 'dossier' as const }])('rejects ineligible debrief requests %o', changes => {
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle(changes));
    expect(() => getLocalBattleDebrief(7, '42')).toThrow('complete battle result');
    expect(repo.getPreviousReports).not.toHaveBeenCalled();
  });

  it.each(['SPG', undefined])('omits direct-fire advice for %s on every local coaching surface', tankType => {
    const game = battle({ shots: 21, hits: 7, pens: 1, tankType });
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(game);
    vi.mocked(repo.getPreviousReports).mockReturnValue(Array(8).fill(game));
    vi.mocked(repo.getBattlesInWindow).mockReturnValue(Array(8).fill(game));
    expect(getLocalBattleDebrief(7, '42').wentWrong).toEqual([]);
    expect(getLocalTankTips(7, 77)?.weaknesses).toEqual([]);
    expect(getLocalBattleDebrief(7, '42').shooting).toEqual([]);
    expect(getLocalTankTips(7, 77)?.shooting).toEqual([]);
    expect(getLocalWeeklyReport(7)?.commonMistakes).toEqual([]);
  });

  it('does not turn two short recorded lives into a pattern when 18 timers are missing', () => {
    const rows = Array.from({ length: 20 }, (_, i) => battle({ survived: false, lifeTime: i < 2 ? 40 : 0 }));
    vi.mocked(repo.getBattlesInWindow).mockReturnValue(rows);
    expect(getLocalWeeklyReport(7)?.commonMistakes).toEqual([]);
  });

  it('uses eligible direct hits as the denominator, dropping implausible and low-volume counters', () => {
    const games = Array.from({ length: 5 }, () => battle({ hits: 7, pens: 1 }));
    games.push(battle({ hits: 2, pens: 0 }), battle({ hits: 99 }));
    vi.mocked(repo.getBattlesInWindow).mockReturnValue(games);
    expect(getLocalWeeklyReport(7)?.commonMistakes[0].evidence).toContain('5 of 5 eligible');
  });

  it('uses up to 20 local games for a tank without any online tank data', () => {
    expect(getLocalTankTips(7, 77)).toBeNull();
    expect(repo.getPreviousReports).toHaveBeenCalledWith(7, 77, today + 1, 20, undefined, undefined);
    const records = Array.from({ length: 10 }, (_, i) => battle({ damage: i < 5 ? 2100 : 1600 }));
    vi.mocked(repo.getPreviousReports).mockReturnValue(records);
    expect(getLocalTankTips(7, 77)?.strengths.join(' ')).toContain('+500');
  });
});
