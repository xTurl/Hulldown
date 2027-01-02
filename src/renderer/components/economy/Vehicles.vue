<script setup lang="ts">
import { romanTier } from '../../../shared/utils/vehicles';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { EconomyQuery, EconomyTank } from '../../../shared/types/economy';
import { tankTypeIcon, TANK_TYPE_LABELS } from '../../utils/tankDisplay';
import { number } from '../../utils/format';
import Icon from '../Icon.vue';
import TankThumbnail from '../TankThumbnail.vue';
import TankTier from '../TankTier.vue';
import WnxValue from '../WnxValue.vue';
import { color, formatted, minimumRankingBattles, netMetrics, rankVehicles, value, vehicleMetrics, type Metric } from './metrics';

const props = defineProps<{ tanks: EconomyTank[]; period: EconomyQuery['period'] }>();
const router = useRouter();
const battleLink = (tank: string) => ({ path: '/', query: { period: String(props.period), reports: '1', tank } });
function openGroup(event: Event) {
  const select = event.target as HTMLSelectElement;
  if (select.value) void router.push(battleLink(select.value));
  select.selectedIndex = 0;
}
const minimum = ref(minimumRankingBattles);
const showBelow = ref(false);
const sorting = ref<Metric>('hourly');
const ascending = ref(false);
const columns = ref<Metric[]>(['battles', 'average', 'hourly', 'profitable', 'median', 'net']);
const visible = computed(() => columns.value.includes(sorting.value) ? columns.value : [...columns.value, sorting.value]);
const itemisedMetrics: Metric[] = ['ammo', 'consumables', 'perShot'];
const ranking = computed(() => rankVehicles(props.tanks, sorting.value, ascending.value, minimum.value));
const groups = computed(() => {
  const { ranked, below } = ranking.value;
  return [
    { ranked: true, rows: ranked },
    { ranked: false, rows: !ranked.length || showBelow.value ? below : [] },
  ];
});
const max = computed(() => Math.max(1, ...ranking.value.ranked.map(t => Math.abs(value(t, sorting.value) ?? 0))));
function sort(key: Metric) {
  ascending.value = key === sorting.value && !ascending.value;
  sorting.value = key;
}
function revealHeader(event: FocusEvent) {
  const wrap = event.currentTarget as HTMLElement;
  if (!(event.target instanceof HTMLButtonElement) || !event.target.closest('thead')) return;
  const first = wrap.querySelector('th')!;
  const fixed = getComputedStyle(first).position === 'sticky' ? first.offsetWidth : 0;
  const left = wrap.getBoundingClientRect().left + wrap.clientLeft;
  const rect = event.target.getBoundingClientRect();
  if (rect.left < left + fixed + 4) wrap.scrollLeft += rect.left - left - fixed - 4;
  else if (rect.right > left + wrap.clientWidth - 4) wrap.scrollLeft += rect.right - left - wrap.clientWidth + 4;
}
</script>

<template>
  <div class="spread">
    <h3 class="section-title">{{ $t('Vehicle ranking') }} · {{ $t('{0} of {1} vehicles', number(ranking.ranked.length), number(tanks.length)) }}</h3>
    <label class="tools note">{{ $t(sorting === 'hourly' ? 'Minimum timed battles' : 'Minimum battles') }}
      <select class="field ranking-minimum" v-model="minimum">
        <option v-for="n in [1, 3, 5, 10, 20, 50, 100]" :key="n" :value="n">{{ n }}</option>
      </select>
    </label>
  </div>
  <details>
    <summary class="action">{{ $t('Columns') }} · {{ visible.length }} <Icon name="down" /></summary>
    <div class="choices">
      <label v-for="(label, key) in vehicleMetrics" :key="key">
        <input v-model="columns" type="checkbox" :value="key" :disabled="sorting === key" /> {{ $t(label) }}
      </label>
    </div>
  </details>
  <p class="note mb-3">
    {{ $t('Select a vehicle to review its battles.') }}
    <span v-if="visible.includes('hourly')">{{ $t('Hourly earnings exclude time in the garage.') }}</span>
    <span v-if="visible.some(key => itemisedMetrics.includes(key))">
      {{ $t('Separate ammo and consumable averages use only reports that list both costs.') }}
    </span>
    <span v-if="minimum < minimumRankingBattles">
      {{ $t('With fewer than five battles, one result can decide the ranking.') }}
    </span>
  </p>
  <div class="table-wrap" @focusin="revealHeader">
    <table class="data-table">
      <thead>
        <tr>
          <th>{{ $t('Vehicle') }}</th>
          <th v-for="key in visible" :key="key" :aria-sort="sorting === key ? (ascending ? 'ascending' : 'descending') : 'none'">
            <button @click="sort(key)">{{ $t(vehicleMetrics[key]) }}
              <Icon v-if="sorting === key" name="down" :class="{ up: ascending }" />
            </button>
          </th>
        </tr>
      </thead>
      <tbody v-for="group in groups" :key="String(group.ranked)" :class="{ unranked: !group.ranked }">
        <tr v-if="!group.ranked && ranking.below.length" class="separator">
          <td :colspan="visible.length + 1">
            <button v-if="ranking.ranked.length" class="action" :aria-expanded="showBelow" @click="showBelow = !showBelow">
              <Icon name="down" :class="{ up: showBelow }" />
              {{ $t('Outside the ranking') }} · {{ number(ranking.below.length) }}
              <span class="note">{{ $t(sorting === 'hourly' ? 'Too few battles with recorded duration' : 'Too few battles') }}</span>
            </button>
            <span v-else class="note">{{ $t('No vehicle meets the minimum. Results are shown without ranking.') }}</span>
          </td>
        </tr>
        <tr v-for="t in group.rows" :key="t.key">
          <td>
            <div v-if="t.reportGroups" class="group">
              <TankThumbnail :image-key="t.key" :type="t.type" />
              <select class="field group-picker" :aria-label="t.name" @change="openGroup">
                <option value="">{{ romanTier(t.tier) }} {{ t.name }}</option>
                <option v-for="(part, i) of t.reportGroups" :key="part.key" :value="part.key">
                  {{ $t('Report group {0}', i + 1) }} · {{ number(part.battles) }} {{ $noun(part.battles, 'battle') }}
                </option>
              </select>
            </div>
            <router-link v-else :to="battleLink(t.key)">
              <TankThumbnail :image-key="t.key" :type="t.type" />
              <img v-if="tankTypeIcon(t.type, t.premium)" :src="tankTypeIcon(t.type, t.premium)" width="24" height="24" :alt="$t(TANK_TYPE_LABELS[t.type!])" />
              <TankTier :tier="t.tier" :image-key="t.key" :tank-id="t.tankId" />{{ t.name }}<Icon name="chev" />
            </router-link>
            <div v-if="group.ranked" class="compare" :style="{ width: 90 * Math.abs(value(t, sorting) ?? 0) / max + '%' }"
              :class="netMetrics.includes(sorting) ? color(value(t, sorting)) : ''" />
          </td>
          <td v-for="key in visible" :key="key" :class="group.ranked && netMetrics.includes(key) ? color(value(t, key)) : ''">
            <template v-if="key === 'wnx'">
              <WnxValue :value="t.wnx" :fallback="t.wnxFallback" />
              <small v-if="t.wnxRated && t.wnxRated < t.battles">{{ t.wnxRated }}/{{ t.battles }}</small>
            </template>
            <template v-else>{{ formatted(t, key) }}</template>
            <small v-if="key === 'hourly' && t.timed < t.battles">{{ number(t.timed) }}/{{ number(t.battles) }}</small>
            <small v-if="itemisedMetrics.includes(key) && t.detailed < t.battles">{{ number(t.detailed) }}/{{ number(t.battles) }}</small>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
summary { cursor: pointer; color: var(--gold); padding-left: 0 }
.choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); margin-bottom: 12px }
label, a, .group { display: flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer }
input { accent-color: var(--gold) }
a { font-weight: 700 }
a:hover { color: var(--gold) }
.group-picker { color: var(--gold); max-width: 240px; padding-left: 6px; font-weight: 700 }
.up { transform: rotate(180deg) }
p.note span { margin-inline-start: 0.25em }
.compare { height: 3px; background: currentColor; margin-bottom: 5px }
small { display: block; color: var(--muted) }
th:first-child, td:first-child { position: sticky; left: 0; z-index: 1 }
td:first-child { background: var(--card); color: var(--gold) }
.unranked td, .unranked td:first-child { color: var(--muted) }
.separator td:first-child { background: var(--table-head); white-space: normal }
.separator button { color: var(--gold); padding-left: 0; flex-wrap: wrap; justify-content: flex-start }
.separator .note { font-weight: 400 }
th:first-child { z-index: 3 }
@media (max-width: 650px) { :is(th,td):first-child { position: static } }
</style>
