import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { useBattleSelection } from '../renderer/composables/useBattleSelection';
import type { BattleRecord, SessionReview } from '../shared/types';

const estimate = { id: 21, accountId: 7, arenaId: 'partial_11', tankKey: 'key', playedAt: 500,
  mapName: 'Lakeville', result: 'win', statsEstimated: true } as BattleRecord;
const report = { ...estimate, arenaId: '11', statsEstimated: false };
const other = { ...report, id: 30, arenaId: '12', mapName: 'Outpost' };
const page = (rows: BattleRecord[], chart: BattleRecord[] = []) => ({ rows, chart }) as SessionReview;

afterEach(() => vi.unstubAllGlobals());

describe('open battle during a scan', () => {
  it('keeps the selected row across sorting and arena ID replacement', async () => {
    const review = shallowRef(page([estimate, other]));
    const selected = useBattleSelection(review);
    selected.value = estimate;
    review.value = page([other], [report, other]);
    await nextTick();
    expect(selected.value).toBe(report);
    review.value = page([other]);
    await nextTick();
    expect(selected.value).toBe(report);
  });

  it('looks up an estimate that moved to another page and rejects unrelated reports', async () => {
    const review = shallowRef(page([estimate]));
    const selected = useBattleSelection(review);
    const getSessionReview = vi.fn().mockResolvedValueOnce(page([other]))
      .mockResolvedValueOnce(page([{ ...report, accountId: 99 }])).mockResolvedValue(page([report]));
    vi.stubGlobal('window', { api: { getSessionReview } });
    selected.value = estimate;
    for (const expected of [estimate, estimate, report]) {
      review.value = page([other]);
      await nextTick();
      await nextTick();
      expect(selected.value).toBe(expected);
    }
    expect(getSessionReview).toHaveBeenCalledWith({ period: 'library', anchorId: estimate.id, limit: 1 });
  });

  it('does not reopen a closed report or change a later selection on a delayed reply', async () => {
    for (const replacement of [null, other]) {
      const review = shallowRef(page([estimate]));
      const selected = useBattleSelection(review);
      let finish!: (value: SessionReview) => void;
      vi.stubGlobal('window', { api: { getSessionReview: () => new Promise(resolve => { finish = resolve; }) } });
      selected.value = estimate;
      review.value = page([other]);
      await nextTick();
      selected.value = replacement;
      finish(page([report]));
      await nextTick();
      expect(selected.value).toBe(replacement);
    }
  });
});
