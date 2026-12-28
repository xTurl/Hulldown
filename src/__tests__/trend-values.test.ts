import { describe, expect, it } from 'vitest';
import { barScale, chartDestination, economyTotals, ratedBattles, wnxCaption } from '../renderer/components/trend-values';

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
  it('distinguishes incomplete and missing historical XVM coverage', () => {
    expect(ratedBattles(100, 1000)).toBe('100/1,000 rated');
    expect(ratedBattles(9242, 9241)).toBe('Out of sync · 9,242 rated, 9,241 on account');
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
