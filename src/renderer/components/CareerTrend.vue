<script setup lang="ts">
import WnxValue from './WnxValue.vue';
import { computed, ref, watch } from 'vue';
import type { ProgressSnapshot } from '../../shared/types';
import { getWn8Color } from '../../shared/utils/wn8';
import { fixed, wnxDescription, clock, date, number, signed } from '../utils/format';
import { ratedBattles, chartDestination } from './trend-values';

const props = defineProps<{ snapshots: ProgressSnapshot[] }>();
const metrics = { wn8: 'WN8', wnx: 'WNX', winRate: 'Win rate', battles: 'Battles' };
const metric = ref<keyof typeof metrics>('wn8');
const focus = ref<number>();
const first = computed(() => props.snapshots[0]);
const last = computed(() => props.snapshots.at(-1)!);
const fmt = (n: number) => (metric.value === 'winRate' ? fixed(n, 1) + '%' : number(n));
const stamp = (s: ProgressSnapshot) => date.format(s.takenAt) + ' · ' + clock.format(s.takenAt);
const graph = computed(() => {
  const rows = props.snapshots.filter((s) => metric.value !== 'wnx' || s.wnx != null);
  if (!rows.length) return null;
  const values = rows.map((s) => s[metric.value]!);
  const min = Math.min(...values),
    max = Math.max(...values);
  const start = rows[0].takenAt;
  const duration = rows.at(-1)!.takenAt - start;
  const points = rows.map((s, i) => ({
    row: s,
    value: values[i],
    x: duration ? ((s.takenAt - start) / duration) * 100 : 50,
    y: max === min ? 50 : ((max - values[i]) / (max - min)) * 100,
  }));
  const change = Math.round((values.at(-1)! - values[0]) * 10) / 10;
  // Legacy entries may be missing the assisted rating. A missing sync
  // breaks the line rather than connecting across an unknown result.
  let previous = -2;
  const paths: string[][] = [];
  const positions = new Map(props.snapshots.map((row, index) => [row, index]));
  for (const point of points) {
    const index = positions.get(point.row)!;
    if (index !== previous + 1) paths.push([]);
    paths.at(-1)!.push(point.x + ',' + point.y);
    previous = index;
  }
  return { min, max, points, change, paths: paths.map((segment) => segment.join(' ')) };
});
const active = computed(
  () => graph.value?.points.find((p) => p.row.id === focus.value) ?? graph.value?.points.at(-1),
);
const activeIndex = computed(() => graph.value?.points.findIndex((p) => p === active.value) ?? -1);
const isRating = computed(() => metric.value === 'wn8' || metric.value === 'wnx');
const activeDescription = computed(() => {
  const point = active.value;
  if (!point) return '';
  const rating = isRating.value ? ' · ' + ratedBattles(metric.value === 'wnx' ? point.row.wnxRatedBattles : point.row.wn8RatedBattles, point.row.battles) : '';
  return stamp(point.row) + ' · ' + fmt(point.value) + rating;
});

function move(event: KeyboardEvent) {
  const points = graph.value?.points;
  if (!points) return;
  const key = event.key === 'ArrowDown' ? 'ArrowLeft' : event.key === 'ArrowUp' ? 'ArrowRight' : event.key;
  const destination = chartDestination(key, activeIndex.value, points.length);
  if (destination == null) return;
  event.preventDefault();
  focus.value = points[destination].row.id;
}

function inspect(e: PointerEvent) {
  const bounds = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const x = ((e.clientX - bounds.left) / bounds.width) * 100;
  const nearest = graph.value?.points.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best));
  focus.value = nearest?.row.id;
}
const visible = ref(30);
watch(metric, () => {
  focus.value = undefined;
});
</script>

<template>
  <section v-if="snapshots.length">
    <div class="spread">
      <h3 class="section-title">{{ $t('WG career history') }}</h3>
      <div class="tabs" :aria-label="$t('Career metric')">
        <button
          v-for="(label, key) in metrics"
          :key="key"
          :aria-pressed="metric === key"
          :title="key === 'wnx' ? $t(wnxDescription) : undefined"
          @click="metric = key"
        >
          {{ $t(label) }}
        </button>
      </div>
    </div>
    <div v-if="graph && active && graph.points.length > 1">
      <div class="graph" role="slider" tabindex="0"
        :aria-label="metrics[metric] + $t(' by sync time')"
        :aria-valuemin="1" :aria-valuemax="graph.points.length"
        :aria-valuenow="activeIndex + 1" :aria-valuetext="activeDescription"
        @keydown="move" @pointermove="inspect" @pointerleave="focus = undefined">
        <span v-if="graph.min !== graph.max" class="high">{{ fmt(graph.max) }}</span>
        <span class="low">{{ fmt(graph.min) }}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <polyline
            v-for="(segment, index) in graph.paths"
            :key="index"
            :points="segment"
            vector-effect="non-scaling-stroke"
            fill="none"
            stroke="var(--gold)"
            stroke-width="2.5"
          />
        </svg>
        <i :style="{ left: active.x + '%' }"><b :style="{ top: active.y + '%' }" /></i>
      </div>
      <div class="spread note mb-3">
        <span>{{ date.format(graph.points[0].row.takenAt) }}</span>
        <strong class="text-fg">{{ activeDescription }}</strong>
        <span>{{ date.format(graph.points.at(-1)!.row.takenAt) }}</span>
      </div>
      <p class="note mb-3">
        <strong :class="{ positive: graph.change > 0, negative: graph.change < 0 }">
          {{ signed(graph.change) }} {{ metric === 'winRate' ? 'pp' : metrics[metric] }}
        </strong>
        {{ $t('across') }} {{ number(graph.points.length) }} {{ $t('saved syncs') }}
        <span v-if="metric === 'wn8'"> {{ $t('· Which battles have XVM values may vary between syncs.') }}</span>
        <span v-if="metric === 'wnx'"> · {{ $t(wnxDescription) }}</span>
      </p>
    </div>
    <p v-else class="note my-4">
      {{ $t('The chart needs two saved values for') }} {{ $t(metrics[metric]) }}{{ $t('. Sync after playing more battles.') }}
    </p>
    <p class="note mb-3" v-if="snapshots.some(s => (s.wn8RatedBattles ?? 0) > s.battles || (s.wnxRatedBattles ?? 0) > s.battles)">
      {{ $t('Account and vehicle counts differed at sync time. We kept both readings. Sync WG again to check the latest totals.') }}
    </p>
    <div class="overflow-x-auto">
      <table class="data-table">
        <thead>
          <tr>
            <th>{{ $t('WG sync') }}</th>
            <th>{{ $t('Battles') }}</th>
            <th>{{ $t('Win rate') }}</th>
            <th>WN8</th>
            <th>{{ $t('XVM coverage') }}</th>
            <th :title="$t(wnxDescription)">{{ $t('WNX') }}</th>
            <th>{{ $t('Avg damage') }}</th>
            <th>{{ $t('Avg XP') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="s in snapshots.slice(-visible).reverse()"
            :key="s.id"
            @mouseenter="focus = s.id"
            @mouseleave="focus = undefined"
            :class="{ related: focus === s.id }"
          >
            <td>{{ stamp(s) }}</td>
            <td>{{ number(s.battles) }}</td>
            <td>{{ fixed(s.winRate, 1) }}%</td>
            <td class="rating" :style="{ '--rating': getWn8Color(s.wn8) }">{{ number(s.wn8) }}</td>
            <td>{{ ratedBattles(s.wn8RatedBattles, s.battles) }}</td>
            <td :title="ratedBattles(s.wnxRatedBattles, s.battles)"><WnxValue :value="s.wnx" />
              <span v-if="s.wnx != null && s.wnxRatedBattles !== s.battles" class="note block">{{ ratedBattles(s.wnxRatedBattles, s.battles) }}</span></td>
            <td>{{ s.battles && s.rawDamage ? number(Math.round(s.rawDamage / s.battles)) : '—' }}</td>
            <td>{{ s.battles && s.rawXp ? number(Math.round(s.rawXp / s.battles)) : '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <button v-if="snapshots.length > visible" class="btn mt-3" @click="visible += 30">{{ $t('Show earlier syncs') }}</button>
    <p class="note mt-3">
      {{ number(last.battles - first.battles) }} {{ $t('battles since the first saved sync. A new point is saved when Wargaming reports more battles and ratings are available.') }}
    </p>
  </section>
  <div v-else class="blank">
    <h3>{{ $t('No saved syncs yet') }}</h3>
    {{ $t('Sync Wargaming after a battle to start tracking your career.') }}
  </div>
</template>

<style scoped>
.graph {
  position: relative;
  height: clamp(90px, 18vh, 210px);
  margin: 24px 12px 10px 68px;
  color: var(--muted);
  font-size: 12px;
  border-block: 1px solid var(--line);
  cursor: crosshair;
}
.graph span {
  position: absolute;
  right: calc(100% + 10px);
}
.high {
  top: -9px;
}
.low {
  bottom: -9px;
}
.graph svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.graph i {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--control);
}
.graph b {
  position: absolute;
  background: var(--gold);
  border-radius: 50%;
  width: 11px;
  height: 11px;
  transform: translate(-50%, -50%);
  border: 2px solid var(--card);
}
</style>
