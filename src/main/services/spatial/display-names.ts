import type { BattleMapResult, RecordedTank } from '../../../shared/types/battle-map';

// Use one name per roster slot in the event list, map, and per-opponent totals.
// Identical models keep their own totals, even if only one has a visible track.
export function applyReplayNames(map: BattleMapResult, lookup: (id: number) => string | undefined) {
  const events = 'events' in map ? map.events : undefined;
  const tanks = [
    ...events?.duels ?? [], ...events?.shots.map(s => s.target) ?? [],
    ...events?.losses.map(s => s.attacker) ?? [], ...events?.zeroHits?.map(h => h.attacker) ?? [],
    ...map.status === 'ready' ? [...map.contacts ?? [], ...map.incoming] : [],
  ];
  const bySlot = new Map<number, RecordedTank>();
  for (const tank of tanks) {
    if (!tank?.name) continue;
    if (tank.tankId) tank.name = lookup(tank.tankId) || tank.name;
    if (tank.slot && !bySlot.has(tank.slot)) bySlot.set(tank.slot, { ...tank, name: tank.name });
  }
  const names = new Map<number, string>();
  for (const [slot, tank] of bySlot) {
    const same = [...bySlot.values()].filter(t => t.name === tank.name);
    names.set(slot, tank.name + (same.length > 1 ? ' #' + (same.indexOf(tank) + 1) : ''));
  }
  for (const tank of tanks) {
    if (tank?.slot && names.has(tank.slot)) tank.name = names.get(tank.slot)!;
  }
}
