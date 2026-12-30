import type { BattleMap } from '../../shared/types/battle-map';
import type { RecordedEventKind, ReplayEvent } from '../../shared/utils/replay-timeline';
import { tr } from '../i18n';
import { number } from './format';

export interface RecordingRow { kind: RecordedEventKind; index: number }

// Several events may share a tick. Changing the flank axis mid-clip also
// rebuilds the timeline, so restore the event from the current set of objects.
export function clipEndEvent(target: number | ReplayEvent, events: ReplayEvent[]) {
  if (typeof target === 'number') return;
  return events.find(e => e.time === target.time && e.kind === target.kind && e.index === target.index);
}

export function activeRecordingRow(event: ReplayEvent | undefined, losses: ReplayEvent[]): RecordingRow | undefined {
  if (!event) return;
  const { kind, index } = event;
  if (kind === 'shot' || kind === 'loss' || kind === 'zeroHit') return { kind, index };
  if (kind === 'hit') {
    // The full loss list shares the matched hit object, even for simultaneous impacts.
    const loss = losses.indexOf(event);
    if (loss >= 0) return { kind: 'loss', index: loss };
  }
}

// Explain the event chosen by replayTimeline, including a shot that also
// happens to be labelled as a relocation in the list of key moments.
export function replayFocusReason(map: BattleMap, focus: ReplayEvent) {
  if (Math.floor(focus.time) <= Math.floor(map.route[0][0].time)) return;
  switch (focus.kind) {
    case 'support':
      return focus.support?.hit ? tr('Lost nearby support before a hit') : tr('Lost nearby support');
    case 'shot': {
      const loss = map.shots[focus.index]?.lost;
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
