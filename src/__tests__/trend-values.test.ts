import { describe, expect, it } from 'vitest';
import { accountRatings, barScale, chartDestination, economyTotals, ratedBattles, wnxCaption } from '../renderer/components/trend-values';

describe('Trend presentation', () => {
  it('retains the WNX estimate and fallback in chart captions without confusing zero with no data', () => {
    expect(wnxCaption(859, true)).toBe('≈859');
    expect(wnxCaption(0, false)).toBe('0');
    expect(wnxCaption(null, true)).toBe('No data');
    expect(wnxCaption(859, false, 1)).toContain('Tomato.gg');
  });
  it('keeps win rates absolute and other metrics relative to the visible maximum', () => {
    expect(barScale('winRate', [30, 35])).toBe(100);
    expect(barScale('avgDamage', [142, 223])).toBe(223);
    expect(barScale('avgKills', [.5, .7])).toBe(.7);
    expect(barScale('avgKills', [0, 0])).toBe(1);
  });
  it('keeps the WG account count separate and flags either rating only when it exceeds that count', () => {
    const info = {
      accountId: 1, username: 'Player', wn8: 1370, wnx: 1376, wn8RatedBattles: 9255, wnxRatedBattles: 9255,
      statistics: { battles: 9250, wins: 4800, damage_dealt: 0, frags: 0, survived_battles: 0, spotted: 0, xp: 0, dropped_capture_points: 0 },
    };
    expect(accountRatings(info)).toMatchObject({
      total: 9250, exceedsTotal: true,
      rows: [{ name: 'WN8', score: 1370, battles: 9255 }, { name: 'WNX', score: 1376, battles: 9255 }],
    });
    expect(accountRatings({ ...info, wn8RatedBattles: 9200 }).exceedsTotal).toBe(true);
    expect(accountRatings({ ...info, wnxRatedBattles: 9250 }).exceedsTotal).toBe(true);
    expect(accountRatings({ ...info, wn8RatedBattles: 9250, wnxRatedBattles: 9200 }).exceedsTotal).toBe(false);
    expect(accountRatings({ ...info, wn8RatedBattles: undefined, wnxRatedBattles: 0 }).exceedsTotal).toBe(false);
  });
  it('distinguishes incomplete and missing historical XVM coverage', () => {
    expect(ratedBattles(100, 1000)).toBe('100/1,000 rated');
    expect(ratedBattles(9242, 9241)).toBe('9,242 battles used for rating · 9,241 on WG account');
    expect(ratedBattles(0, 1000)).toBe('0/1,000 rated');
    expect(ratedBattles(null, 1000)).toBe('Coverage unknown');
    expect(ratedBattles(undefined, 1000)).toBe('Coverage unknown');
  });
  it('reconciles all costs including days with losses', () => {
    const totals = economyTotals([
      { day: '2026-12-22', battles: 2, wins: 1, grossCredits: 800, totalRepairs: 600, netCredits: -100 },
      { day: '2026-12-23', battles: 3, wins: 3, grossCredits: 2000, totalRepairs: 100, netCredits: 1300 },
    ]);
    expect(totals).toEqual({ battles: 5, grossCredits: 2800, totalRepairs: 700, otherCosts: 900, netCredits: 1200 });
  });
  it('moves within the chart, letting Tab leave and Enter open the active report', () => {
    expect(chartDestination('Home', 27, 100)).toBe(0);
    expect(chartDestination('End', 27, 100)).toBe(99);
    expect(chartDestination('ArrowLeft', 0, 100)).toBe(0);
    expect(chartDestination('ArrowRight', 99, 100)).toBe(99);
    expect(chartDestination('ArrowLeft', 2, 100)).toBe(1);
    expect(chartDestination('ArrowRight', 2, 100)).toBe(3);
    expect(chartDestination('Enter', 2, 100)).toBeUndefined();
    expect(chartDestination('Tab', 2, 100)).toBeUndefined();
  });
});
