import type { BattleMap } from '../../shared/types/battle-map';
import type { ReplayEvent } from '../../shared/utils/replay-timeline';
import { tr } from '../i18n';
import { number } from './format';

// Explain the event chosen by replayTimeline, including a shot that also
// happens to be labelled as a relocation in the list of key moments.
export function replayFocusReason(map: BattleMap, focus: ReplayEvent) {
  if (Math.floor(focus.time) <= Math.floor(map.route[0][0].time)) return;
  switch (focus.kind) {
    case 'support':
      return focus.support?.hit ? tr('Lost nearby support before a hit') : tr('Lost nearby support');
    case 'shot': {
      const loss = map.shots[focus.index].lost;
      return loss ? tr('Most HP lost after firing · {0} HP', number(loss)) : tr('First shot');
    }
    case 'hit':
      return tr('Biggest incoming hit · {0} HP', number(map.incoming[focus.index].lost));
    case 'flank':
      return tr('Outnumbered on your flank');
    case 'contact':
      return tr('First recorded enemy');
  }
}
