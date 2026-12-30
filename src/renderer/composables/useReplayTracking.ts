import { computed, ref, type Ref } from 'vue';
import type { BattleMap, MapPoint, VehicleContact } from '../../shared/types/battle-map';
import { contactsAt, healthAt, lostContactsAt, markerAt, observationTrail, observationWindows, recentContacts, supportAt } from '../../shared/utils/replay-positions';

export type MarkerId = number | string;
export interface ReplayTank extends VehicleContact {
  id: MarkerId;
  ally: boolean;
  windows: ReturnType<typeof observationWindows>;
}
export type TeamRow = ReplayTank & { sector?: string; distance?: number; hp?: ReturnType<typeof healthAt>; minimap?: boolean };

export function useReplayTracking(map: BattleMap, time: Ref<number>, end: number, position: Ref<MapPoint | undefined>, showLastKnown = ref(true)) {
  const selected = ref<MarkerId>();
  const hovered = ref<MarkerId>();
  const showAllies = ref(true);
  const showEnemies = ref(true);
  const contacts = computed(() => contactsAt(map, time.value));
  const support = computed(() => supportAt(map, time.value, position.value));
  const start = map.route[0][0].time;
  // Keep the original roster slots even if two tanks share a name or some
  // have no usable observations. Letters and numbers are separate keys.
  function roster(team: VehicleContact[] = [], ally: boolean): ReplayTank[] {
    return team.map((tank, i) => ({
      ...tank, ally, id: ally ? String.fromCharCode(65 + i) : i + 1,
      windows: observationWindows(tank, map.size, ally, start, end),
    }));
  }
  const allies = roster(map.allies, true), enemies = roster(map.contacts, false);
  const lost = computed(() => lostContactsAt(enemies, time.value));
  const recent = computed(() => recentContacts(lost.value, time.value));
  const tanks = [...allies, ...enemies].filter(t => t.windows.length);
  const active = computed(() => {
    const player = position.value;
    const red = contacts.value.map(c => ({
      ...enemies[c.number - 1], x: c.x, y: c.y, sector: c.sector, gunBearing: c.gunBearing,
      distance: player && Math.hypot(player.x - c.x, player.y - c.y) * map.size, minimap: c.minimapUntil != null,
    }));
    const green = (support.value?.vehicles ?? []).map(c => ({
      ...allies[c.index], x: c.x, y: c.y, sector: c.sector, distance: c.distance, gunBearing: c.gunBearing,
      minimap: c.minimapUntil != null,
    }));
    return new Map([...red, ...green].map(t => [t.id, { ...t, hp: t.minimap ? undefined : healthAt(t.health, time.value) }]));
  });
  const rows = computed<TeamRow[]>(() => tanks.map(t => active.value.get(t.id) ?? t));
  const markers = computed(() => {
    const visible = [...active.value.values()].filter(c => c.ally ? showAllies.value : showEnemies.value);
    const current = visible.map(t => ({ ...t, ...markerAt(t, time.value, map.size, t.ally), lastSeen: undefined }));
    // Keep old sightings below current markers and out of the team counts.
    const previous = showEnemies.value && showLastKnown.value ? lost.value.map(last => ({
      ...enemies[last.number - 1], ...last, hp: undefined, gunBearing: undefined, minimap: false,
    })) : [];
    const positions = [...previous, ...current];
    // Draw the chosen tank last, even when two tracks overlap exactly.
    const top = hovered.value ?? selected.value;
    return top == null ? positions : positions.sort((a, b) => Number(a.id === top) - Number(b.id === top));
  });
  const tracked = computed(() => tanks.find(t => t.id === selected.value));
  const observation = computed(() => tracked.value && active.value.get(tracked.value.id));
  const trace = computed(() => {
    const t = tracked.value;
    return t && observation.value ? observationTrail(t.samples, time.value, t.windows) : [];
  });
  const earlier = computed(() => tracked.value?.windows.findLast(w => w.start < time.value)?.start);
  const later = computed(() => tracked.value?.windows.find(w => w.start > time.value)?.start);
  function selectTank(id: MarkerId) {
    selected.value = selected.value === id ? undefined : id;
    const tank = tracked.value;
    if (!tank) return;
    if (tank.ally) showAllies.value = true;
    else showEnemies.value = true;
    if (!observation.value) return later.value ?? earlier.value;
  }
  function toggleTeam(ally: boolean) {
    const visible = ally ? showAllies : showEnemies;
    visible.value = !visible.value;
    if (!visible.value && tracked.value?.ally === ally) selected.value = undefined;
  }
  return { contacts, recent, support, markers, rows, selected, hovered, tracked, observation, trace,
    earlier, later, selectTank, showAllies, showEnemies, showLastKnown, toggleTeam };
}
