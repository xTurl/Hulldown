import { shallowRef, watch, type Ref } from 'vue';
import type { BattleRecord, SessionReview } from '../../shared/types';
import { isReport } from '../../shared/utils/training';
import { uiEvent } from '../diagnostics';

// The arena ID can change when a partial becomes a full report. Never
// substitute the first row if the original SQLite record has disappeared.
export function useBattleSelection(review: Ref<SessionReview | null>) {
  const selected = shallowRef<BattleRecord | null>(null);
  watch(review, async (current, _, cleanup) => {
    const battle = selected.value;
    if (!battle || !current) return;
    let stale = false;
    cleanup(() => { stale = true; });
    const matches = (b: BattleRecord) => b.id === battle.id && b.accountId === battle.accountId
      && b.playedAt === battle.playedAt && b.mapName === battle.mapName && b.tankKey === battle.tankKey;
    let next = current.rows.find(matches) ?? current.chart.find(matches);
    if (!next && !isReport(battle)) {
      // A new battle or a rating correction can move the selected row to
      // a different page, or out of the Monitor's last three battles.
      try {
        const page = await window.api.getSessionReview({ period: 'library', anchorId: battle.id, limit: 1 });
        if (stale || selected.value !== battle) return;
        next = page.rows.find(matches);
        if (!next) uiEvent('report-view', 'warn', { match: false });
      } catch {
        if (!stale) uiEvent('report-view', 'error');
      }
    }
    if (next) selected.value = next;
  });
  return selected;
}
