<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { MarkerId, TeamRow } from '../composables/useReplayTracking';
import { number } from '../utils/format';
import { TANK_TYPE_LABELS } from '../utils/tankDisplay';
import type { supportAt } from '../../shared/utils/replay-positions';
import { supportRadius } from '../../shared/utils/replay-positions';
import ReplayTankIcon from './ReplayTankIcon.vue';
import TankLabel from './TankLabel.vue';

const props = defineProps<{
  rows: TeamRow[];
  support: ReturnType<typeof supportAt>;
  selected?: MarkerId;
  hovered?: MarkerId;
  time: number;
  located: boolean;
  partial?: boolean;
}>();
defineEmits<{ select: [id: MarkerId]; hover: [id?: MarkerId] }>();
const all = ref(false);
const panel = ref<HTMLElement>();
const teams = computed(() => [true, false].map(ally => {
  const tanks = props.rows.filter(t => t.ally === ally);
  const visible = tanks.filter(t => t.sector);
  return { ally, count: visible.length, tanks: all.value ? tanks : visible, available: tanks.length };
}));
// Reveal a pick from the map without scrolling the surrounding report.
const selectedIndex = computed(() => {
  if (props.selected == null) return -1;
  const team = teams.value[typeof props.selected === 'string' ? 0 : 1];
  return team.tanks.findIndex(t => t.id === props.selected);
});
watch([() => props.selected, all, selectedIndex], () => {
  const row = panel.value?.querySelector<HTMLElement>('button[aria-pressed=true]');
  const list = row?.parentElement;
  if (!row || !list) return;
  const item = row.getBoundingClientRect(), box = list.getBoundingClientRect();
  if (item.top < box.top) list.scrollTop += item.top - box.top;
  else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom;
}, { flush: 'post' });
</script>

<template>
  <section ref="panel" class="teams" :aria-label="$t('Vehicles on the map')">
    <div class="spread">
      <span v-if="support && located" class="nearest">
        {{ $t('Allies within {0} m', supportRadius) }} <b>{{ support.nearby }}</b>
      </span>
      <span v-else>{{ $t('Vehicles on the map') }}</span>
      <label><input v-model="all" type="checkbox" />{{ $t('Entire replay') }}</label>
    </div>
    <div class="columns">
      <div v-for="team in teams" :key="String(team.ally)" :class="team.ally ? 'allies' : 'enemies'">
        <h4>
          <span>{{ $t(team.ally ? 'Allies' : 'Enemies') }}</span>
          <b v-if="all">{{ team.available }}</b>
          <b v-else-if="team.ally && support && !partial" :title="$t('Recorded allies / allies still alive')">{{ team.count }}/{{ support.alive }}</b>
          <b v-else>{{ team.count }}</b>
        </h4>
        <div v-if="team.tanks.length" class="roster">
          <button v-for="tank of team.tanks" :key="tank.id" :aria-pressed="selected === tank.id"
            :class="{ hovering: hovered === tank.id, absent: !tank.sector, platoon: tank.platoon }"
            :title="[tank.name, tank.platoon && $t('Your platoon'), $t(TANK_TYPE_LABELS[tank.tankType ?? ''] || 'Unknown class'),
              tank.minimap && $t('Minimap'), tank.hp && number(tank.hp.current) + '/' + number(tank.hp.max) + ' HP', $t('Track vehicle')].filter(Boolean).join(' · ')"
            @mouseenter="$emit('hover', tank.id)" @mouseleave="$emit('hover')"
            @click="$emit('select', tank.id)">
            <b>{{ tank.id }}</b><ReplayTankIcon :type="tank.tankType" />
            <span class="name"><TankLabel :tank-id="tank.tankId" :name="tank.name" /><span v-if="tank.platoon" class="sr-only"> · {{ $t('Your platoon') }}</span></span>
            <span v-if="tank.sector" class="place">
              <strong>{{ tank.sector }}</strong>
              <small v-if="tank.distance != null">{{ number(Math.round(tank.distance)) }} m</small>
            </span>
            <small v-else>{{ tank.destroyedAt != null && time >= tank.destroyedAt ? $t('Destroyed') : $t('No contact') }}</small>
          </button>
        </div>
        <p v-else-if="team.ally" class="note">{{ !support ? $t('No verified allied positions for this route.')
          : !support.alive ? $t('Last ally alive') : $t('No allied positions recorded at this time.') }}</p>
        <p v-else class="note">{{ team.available ? $t('No enemy positions recorded at this time.') : $t('No verified enemy positions for this route.') }}</p>
      </div>
    </div>
    <p v-if="support?.nearest" class="note">
      {{ $t('Closest recorded ally') }} · {{ support.nearest.letter }} · {{ support.nearest.name }} · {{ support.nearest.sector }} · {{ number(Math.round(support.nearest.distance!)) }} m
    </p>
  </section>
</template>

<style scoped>
.teams { margin: 0 0 14px; font-size: 13px; container-type: inline-size; }
@container (max-width: 640px) {
  .name :deep(.thumbnail) { display: none; }
}
.spread, label { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
label { min-height: 38px; cursor: pointer; color: var(--muted); }
input { accent-color: var(--gold); }
.nearest b { margin-left: 4px; color: var(--good); }
.columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.allies { --team: var(--good); }
.enemies { --team: var(--bad); }
.platoon { --team: var(--gold); }
.platoon .name { color: var(--team); }
h4 { display: flex; align-items: center; justify-content: space-between; gap: 4px; font-weight: 700;
  padding: 6px 9px; color: var(--team); background: color-mix(in srgb, var(--team) 9%, transparent); }
.roster { max-height: 220px; overflow-y: auto; scrollbar-width: thin; overscroll-behavior: contain; }
button { width: 100%; padding: 4px 6px; min-height: 44px; display: grid; align-items: center; gap: 5px;
  grid-template-columns: 1.3em 20px minmax(0,1fr) auto; border-bottom: 1px solid var(--line); text-align: left; }
button b { text-align: center; font-size: 12px; color: var(--team); }
button svg { width: 20px; color: var(--team); }
.name { line-height: 1.15; font-weight: 600; }
.absent { color: var(--muted); row-gap: 0; }
.absent > small { grid-column: 3 / -1; }
.absent .name { grid-column: 3 / -1; }
.absent > b, .absent > svg { grid-row: 1 / 3; }
.place { display: grid; line-height: 1.2; text-align: right; white-space: nowrap; }
small { color: var(--muted); font-size: 11px; }
button:hover, .hovering { background: var(--sub); }
button[aria-pressed=true] { box-shadow: inset 3px 0 var(--team); background: color-mix(in srgb, var(--team) 14%, transparent); }
.note { margin: 6px 0; font-size: 12px; }
@media (max-width: 520px) {
  .columns { gap: 6px; }
  button { font-size: 12px; gap: 3px; grid-template-columns: 1.2em minmax(0,1fr); padding: 5px 3px; }
  button b, .absent > b { grid-row: 1; }
  button svg, .absent > svg { grid-row: 2; width: 15px; }
  .place, .absent > small, .absent .name { grid-column: 2; }
  .place { display: flex; gap: 5px; }
  h4 { padding-inline: 5px; font-size: 12px; }
}
</style>
