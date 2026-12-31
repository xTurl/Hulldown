<script setup lang="ts">
import { computed, ref } from 'vue';
import type { EconomyQuery, EconomyTank } from '../../../shared/types/economy';
import { tankTypeIcon, TANK_TYPE_LABELS } from '../../utils/tankDisplay';
import { number } from '../../utils/format';
import Icon from '../Icon.vue';
import WnxValue from '../WnxValue.vue';
import { color, formatted, netMetrics, value, vehicleMetrics, type Metric } from './metrics';

const props = defineProps<{ tanks: EconomyTank[]; period: EconomyQuery['period'] }>();
const minimum = ref(1);
const sorting = ref<Metric>('hourly');
const ascending = ref(false);
const columns = ref<Metric[]>(['battles', 'average', 'hourly', 'profitable', 'median', 'net']);
const visible = computed(() => columns.value.includes(sorting.value) ? columns.value : [...columns.value, sorting.value]);
const sorted = computed(() => props.tanks.filter(t => t.battles >= minimum.value).sort((a, b) => {
  const x = value(a, sorting.value), y = value(b, sorting.value);
  if (x == null || y == null) return Number(x == null) - Number(y == null);
  return (ascending.value ? x - y : y - x) || b.battles - a.battles || a.name.localeCompare(b.name);
}));
const max = computed(() => Math.max(1, ...sorted.value.map(t => Math.abs(value(t, sorting.value) ?? 0))));
function sort(key: Metric) {
  ascending.value = key === sorting.value && !ascending.value;
  sorting.value = key;
}
</script>

<template>
  <div class="spread">
    <h3 class="section-title">{{ $t('Vehicle ranking') }} · {{ sorted.length }}</h3>
    <label class="tools note">{{ $t('Minimum battles') }}
      <select class="field" v-model="minimum">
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
  <p class="note mb-3">{{ $t('Select a vehicle to review its battles. Hourly rates use recorded battle time. Ammo and consumables use itemised reports only.') }}</p>
  <div v-if="!sorted.length" class="blank">
    <button class="btn" @click="minimum = 1">{{ $t('Show all vehicles') }}</button>
  </div>
  <div v-else class="table-wrap">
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
      <tbody>
        <tr v-for="t in sorted" :key="t.key">
          <td>
            <router-link :to="{ path: '/', query: { period: String(period), reports: '1', tank: t.key } }">
              <img v-if="tankTypeIcon(t.type, t.premium)" :src="tankTypeIcon(t.type, t.premium)" width="24" height="24" :alt="$t(TANK_TYPE_LABELS[t.type!])" />
              <span class="dim">{{ t.tier ?? '—' }}</span>{{ t.name }}<Icon name="chev" />
            </router-link>
            <div class="compare" :style="{ width: 90 * Math.abs(value(t, sorting) ?? 0) / max + '%' }"
              :class="netMetrics.includes(sorting) ? color(value(t, sorting)) : ''" />
          </td>
          <td v-for="key in visible" :key="key" :class="netMetrics.includes(key) ? color(value(t, key)) : ''">
            <template v-if="key === 'wnx'">
              <WnxValue :value="t.wnx" :fallback="t.wnxFallback" />
              <small v-if="t.wnxRated && t.wnxRated < t.battles">{{ t.wnxRated }}/{{ t.battles }}</small>
            </template>
            <template v-else>{{ formatted(t, key) }}</template>
            <small v-if="key === 'hourly' && t.timed < t.battles">{{ number(t.timed) }}/{{ number(t.battles) }}</small>
            <small v-if="['ammo','consumables','perShot'].includes(key) && t.detailed < t.battles">{{ number(t.detailed) }}/{{ number(t.battles) }}</small>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
summary { cursor: pointer; color: var(--gold); padding-left: 0 }
.choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); margin-bottom: 12px }
label, a { display: flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer }
input { accent-color: var(--gold) }
a { font-weight: 700 }
a:hover { color: var(--gold) }
.up { transform: rotate(180deg) }
.compare { height: 3px; background: currentColor; margin-bottom: 5px }
small { display: block; color: var(--muted) }
th:first-child, td:first-child { position: sticky; left: 0; z-index: 1 }
td:first-child { background: var(--card); color: var(--gold) }
th:first-child { z-index: 3 }
@media (max-width: 650px) { :is(th,td):first-child { position: static } }
</style>
