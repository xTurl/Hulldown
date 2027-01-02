<script setup lang="ts" generic="T extends TankOption">
import NationFlag from './NationFlag.vue';
import { romanTier } from '../../shared/utils/vehicles';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { TANK_TYPE_LABELS, tankTypeIcon } from '../utils/tankDisplay';
import { tankMatches, type TankOption } from '../utils/tankMetrics';
import TankThumbnail from './TankThumbnail.vue';

const selected = defineModel<T | null>({ required: true });
const props = defineProps<{ label: string; tanks: T[]; exclude?: number; compact?: boolean }>();
const listId = useId();
const text = ref('');
const open = ref(false);
const active = ref(-1);
const matches = computed(() => tankMatches(props.tanks, text.value, props.exclude).slice(0, 12));
const current = computed(() => matches.value[active.value]);
const optionId = (id: number) => `${listId}-${id}`;
let editingSelection = false;

watch(selected, tank => {
  // Only a local keystroke can leave text in an empty picker. The route
  // and a refreshed list can also remove the selected vehicle.
  if (tank || !editingSelection) text.value = tank?.name ?? '';
  editingSelection = false;
}, { immediate: true });

function change(event: Event) {
  text.value = (event.target as HTMLInputElement).value;
  if (selected.value) {
    editingSelection = true;
    selected.value = null;
  }
  open.value = true;
  active.value = -1;
}

function close() {
  open.value = false;
  active.value = -1;
}

function choose(tank?: T) {
  if (!tank) return;
  selected.value = tank;
  text.value = props.compact ? '' : tank.name;
  close();
}

function move(step: number) {
  open.value = true;
  const count = matches.value.length;
  if (!count) return;
  active.value = active.value < 0 ? (step > 0 ? 0 : count - 1) : (active.value + step + count) % count;
  nextTick(() => {
    if (current.value) document.getElementById(optionId(current.value.tankId))?.scrollIntoView({ block: 'nearest' });
  });
}
</script>

<template>
  <div class="picker" :class="{ compact }">
    <label :class="{ 'sr-only': compact }" :for="listId + '-input'">{{ $t(label) }}</label>
    <div class="picker-field">
      <svg v-if="compact && !text" class="search-icon" aria-hidden="true" width="17" height="17" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
      </svg>
      <TankThumbnail v-if="selected && !compact" class="chosen" :image-key="selected.imageKey" :tank-id="selected.tankId" :type="selected.type" />
      <input :id="listId + '-input'" type="search" role="combobox" autocomplete="off"
        aria-autocomplete="list" :aria-controls="listId" :aria-expanded="open"
        :aria-activedescendant="open && current ? optionId(current.tankId) : undefined"
        :value="text" :placeholder="$t(compact ? label : 'Search your tanks')" @input="change" @focus="open = true"
        @click="open = true" @blur="close"
        @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="open && choose(current ?? matches[0])"
        @keydown.esc.stop.prevent="close"
      />
      <ul v-show="open" :id="listId" role="listbox" :aria-label="$t(label)">
        <li v-for="(tank, i) of matches" :id="optionId(tank.tankId)" :key="tank.tankId"
          role="option" :aria-selected="selected?.tankId === tank.tankId"
          :class="{ highlight: active === i }"
          @mousedown.prevent @click="choose(tank)" @mousemove="active = i"
        >
          <TankThumbnail :image-key="tank.imageKey" :tank-id="tank.tankId" :type="tank.type" />
          <img v-if="tankTypeIcon(tank.type)" :src="tankTypeIcon(tank.type, tank.isPremium)" :alt="$t(TANK_TYPE_LABELS[tank.type])" />
          <span>{{ tank.name }}</span>
          <small><b>{{ romanTier(tank.tier) }}</b><NationFlag :nation="tank.nation" /></small>
        </li>
        <li v-if="!matches.length" role="option" aria-disabled="true">{{ $t('No matching tank. Try another name.') }}</li>
      </ul>
    </div>
    <div v-if="selected" class="identity">
      <img v-if="tankTypeIcon(selected.type)" :src="tankTypeIcon(selected.type, selected.isPremium)" alt="" />
      <span>{{ $t('Tier') }} {{ romanTier(selected.tier) }} · {{ $t(TANK_TYPE_LABELS[selected.type] ?? selected.type) }}</span>
      <NationFlag :nation="selected.nation" />
      <span v-if="selected.isPremium" class="text-gold">Premium</span>
    </div>
  </div>
</template>

<style scoped>
.picker { min-width: 0; }
label { display: block; font: 800 1rem var(--display); text-transform: uppercase; color: var(--gold); margin-bottom: .35rem; }
.picker-field { position: relative; }
.chosen { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); width: 64px; height: 40px; }
.chosen + input { padding-left: 82px; }
input { font-size: 1.1rem; font-weight: 700; width: 100%; padding: .6rem .8rem; border: 1px solid var(--line); border-left: 4px solid var(--accent); background: var(--card); border-radius: 7px; }
ul { position: absolute; z-index: 8; width: 100%; top: calc(100% + 4px); background: var(--card); border: 1px solid var(--line); box-shadow: 0 12px 30px #0005; overflow-y: auto; max-height: min(45vh, 23rem); }
li, .identity { display: flex; align-items: center; gap: .45rem; }
li { padding: .3rem .6rem; min-height: 46px; cursor: pointer; }
li span:not(.thumbnail) { overflow-wrap: anywhere; }
li.highlight { background: var(--gold-bg); color: var(--gold); }
li[aria-disabled] { color: var(--muted); cursor: default; }
img { flex: none; width: 22px; height: 22px; object-fit: contain; }
small, .identity { color: var(--muted); font-size: .82rem; }
small { display: flex; align-items: center; gap: 10px; margin-left: auto; }
small b { color: var(--gold); font: 800 16px var(--display); }
.identity { margin-top: .4rem; flex-wrap: wrap; }
.compact { width: 205px; max-width: 100%; }
.compact input { font-size: 13px; border: 1px solid var(--control); height: 44px; padding-right: 32px; }
.search-icon { position: absolute; right: 12px; top: 12px; pointer-events: none; color: var(--muted); }
.compact input:hover { border-color: var(--gold); }
.compact input::placeholder { color: var(--fg); }
.compact ul { width: min(390px, 85vw); }
@media (max-width: 760px) {
  .chosen, li .thumbnail { display: none; }
  .chosen + input { padding-left: .8rem; }
}
</style>
