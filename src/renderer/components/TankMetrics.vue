<script setup lang="ts">
import { computed } from 'vue';
import type { ReplayTankStat, Tank } from '../../shared/types';
import { getWn8Color, getWrColor } from '../../shared/utils/wn8';
import { difference, formatMetric, metricNames, tankMetrics, type Metric } from '../utils/tankMetrics';
import { assistedRating } from '../utils/format';

const props = defineProps<{
  left: Tank | ReplayTankStat | null;
  right: Tank | null;
  leftLabel: string;
  rightLabel: string;
}>();
const pair = computed(() => props.left && 'name' in props.left && props.right
  ? [props.left.tankId, props.right.tankId] : null);

const metrics: Metric[] = [
  'battles', 'wins', 'winRate', 'wn8', 'wnx', 'avgDamage', 'avgAssist', 'avgKills',
  'survivalRate', 'avgBlocked', 'radio', 'tracking', 'avgSpots', 'avgXp',
];
const rows = computed(() => {
  const left = props.left && tankMetrics(props.left);
  const right = props.right && tankMetrics(props.right);
  return metrics.map(key => {
    const a = left?.[key] ?? null;
    const b = right?.[key] ?? null;
    const sample = key === 'battles' || key === 'wins';
    const scale = sample || a == null || b == null ? 0 : Math.max(a, b);
    return { key, a, b, sample, scale };
  });
});

function color(key: Metric, value: number | null) {
  if (value == null) return;
  if (key === 'wn8' || key === 'wnx') return getWn8Color(value);
  if (key === 'winRate') return getWrColor(value);
}
</script>

<template>
  <div class="metrics">
    <table class="data-table" :aria-label="`${leftLabel} compared with ${rightLabel}`">
      <thead>
        <tr>
          <th scope="col">Metric</th>
          <th class="side-a" scope="col">
            <RouterLink v-if="pair" :to="'/tanks/' + pair[0]">{{ leftLabel }}</RouterLink>
            <template v-else>{{ leftLabel }}</template>
          </th>
          <th class="side-b" scope="col">
            <RouterLink v-if="pair" :to="'/tanks/' + pair[1]">{{ rightLabel }}</RouterLink>
            <template v-else>{{ rightLabel }}</template>
          </th>
          <th scope="col">Difference<span v-if="pair"> (A − B)</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="{ key, a, b, sample, scale } in rows" :key="key" :class="{ sample }">
          <td :title="key === 'wnx' ? assistedRating : undefined">{{ metricNames[key] }}</td>
          <td>
            <div class="meter">
              <span v-if="scale && a != null" class="track" aria-hidden="true">
                <i :style="{ width: a / scale * 100 + '%' }" />
              </span>
              <span :class="{ rating: color(key, a) }" :style="{ '--rating': color(key, a) }">{{ formatMetric(key, a) }}</span>
            </div>
          </td>
          <td>
            <div class="meter right">
              <span :class="{ rating: color(key, b) }" :style="{ '--rating': color(key, b) }">{{ formatMetric(key, b) }}</span>
              <span v-if="scale && b != null" class="track" aria-hidden="true">
                <i :style="{ width: b / scale * 100 + '%' }" />
              </span>
            </div>
          </td>
          <td>{{ sample && !pair ? '' : difference(key, a, b) }}</td>
        </tr>
      </tbody>
    </table>
    <p class="legend">
      Difference = {{ leftLabel }} − {{ rightLabel }}. Rates use percentage points (pp).
      <template v-if="rows.some(row => row.a == null || row.b == null)">A dash means missing data or rating inputs.</template>
    </p>
  </div>
</template>

<style scoped>
.metrics { --steel: color-mix(in srgb, var(--muted) 65%, #49869f); }
.metrics a { text-decoration: underline; text-underline-offset: .22em; }
table { width: 100%; min-width: 520px; table-layout: fixed; }
.data-table :is(td, th) { height: 41px; padding: .4rem .85rem; }
.data-table th { white-space: normal; overflow-wrap: anywhere; }
.data-table th:first-child { width: 25%; }
.data-table th:last-child { width: 19%; }
.data-table th.side-a { color: var(--gold); }
.data-table th.side-b { color: var(--steel); text-align: left; }
.data-table :is(td, th):nth-child(2) { border-right: 1px solid var(--line); }
.data-table td:first-child, .data-table .sample td { color: var(--muted); }
.data-table .sample + tr:not(.sample) td { border-top: 2px solid var(--line); }
.meter { display: flex; gap: .75rem; align-items: center; justify-content: flex-end; font-weight: 650; }
.meter.right { justify-content: flex-start; }
.meter > span:not(.track) { min-width: 4.1em; }
.track { flex: 1; background: var(--sub); height: 6px; }
.track i { display: block; margin-left: auto; height: 100%; background: var(--gold); }
.right .track i { background: var(--steel); margin-left: 0; }
.legend { margin-top: .6rem; font-size: .82rem; color: var(--muted); }
@media (max-width: 590px) {
  .metrics { overflow-x: auto; }
}
@media (max-width: 820px) {
  .data-table :is(td, th) { padding: .45rem .6rem; }
  .meter { gap: .3rem; }
}
</style>
