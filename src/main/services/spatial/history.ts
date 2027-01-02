import type { BattleMap, MapHistory, MapVisit } from '../../../shared/types/battle-map';
import { playerAt } from '../../../shared/utils/replay-positions';
import { tacticalDecisions } from '../../../shared/utils/replay-support';
import { openingFlankAxis } from '../../../shared/utils/replay-flanks';
import { readBattleMap, type HistoryField, type MapRequest } from './read';

export type VisitRequest = Pick<MapVisit, 'id' | 'playedAt' | 'type' | 'tank' | 'mode' | 'result'> & { request: MapRequest };

export function visitPoints(map: BattleMap) {
  function at(time: number) {
    const p = playerAt(map.route, time);
    if (p) return { x: p.x, y: p.y, time };
  }
  const first = map.events?.losses[0];
  const loss = first && at(first.time);
  const decision = tacticalDecisions(map, openingFlankAxis(map)).support;
  const shots = map.shotsVerified ? map.shots.flatMap(({ x, y, time }, index) => {
    const event = map.events?.shots[index];
    return event?.time === time && event.target?.dealt ? [{ x, y, time, dealt: event.target.dealt }] : [];
  }) : [];
  const { x, y } = map.route[0][0];
  const route = map.route.map(part => part.filter(p => p.time <= 90)
    .filter((_, i, points) => i % 4 === 0 || i === points.length - 1)
    .map(({ x, y }) => ({ x, y }))).filter(part => part.length > 1);
  return { start: { x, y }, route, opening: at(90), loss: loss && { ...loss, lost: first!.lost },
    support: decision && at(decision.support.changedAt), shots, older: map.olderMap };
}

export function readHistory(batch: VisitRequest[], reader: WebAssembly.Module): MapHistory {
  const field: HistoryField = {};
  const visits: MapVisit[] = [];
  for (const { request, ...row } of batch) {
    try {
      const map = readBattleMap(request, reader, field);
      if (map.status !== 'ready' || !field.side) continue;
      visits.push({ ...row, side: field.side, ...visitPoints(map) });
    } catch { /* One damaged recording cannot invalidate the other visits. */ }
  }
  return { checked: batch.length, visits, background: field.data?.background };
}
