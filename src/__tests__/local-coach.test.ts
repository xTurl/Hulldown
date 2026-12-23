import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleRecord } from '../shared/types';
import * as repo from '../main/services/repos/battles-repo';
import { getLocalBattleDebrief, getLocalTankTips, getLocalWeeklyReport } from '../main/coach/local-coach';

vi.mock('../main/services/repos/battles-repo', () => ({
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
    expect(repo.getPreviousReports).toHaveBeenCalledWith(7, 'P1', today, 30, undefined, undefined);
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

  it('does not use a random battle reference for other game modes', () => {
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(battle({ bonusType: 4, hits: 0, pens: 0, shots: 0 }));
    expect(getLocalBattleDebrief(7, '42').wentWrong).toEqual([]);
    expect(repo.getPreviousReports).not.toHaveBeenCalled();
  });

  it.each(['SPG', undefined])('omits direct-fire advice for %s on every local coaching surface', tankType => {
    const game = battle({ shots: 21, hits: 7, pens: 1, tankType });
    vi.mocked(repo.getBattleByArenaId).mockReturnValue(game);
    vi.mocked(repo.getPreviousReports).mockReturnValue(Array(8).fill(game));
    vi.mocked(repo.getBattlesInWindow).mockReturnValue(Array(8).fill(game));
    expect(getLocalBattleDebrief(7, '42').wentWrong).toEqual([]);
    expect(getLocalTankTips(7, 77)?.weaknesses).toEqual([]);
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
