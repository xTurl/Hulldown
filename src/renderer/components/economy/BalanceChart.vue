<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { EconomyReport } from '../../../shared/types/economy';
import { clock, date, number, signed } from '../../utils/format';
import { tr } from '../../i18n';
import { chartDestination } from '../trend-values';
import { color } from './metrics';

const props = defineProps<Pick<EconomyReport, 'days' | 'timeline'>>();
const daily = ref(false);
const index = ref(0);

const points = computed(() => {
  let total = 0;
  const entries = props.timeline ?? props.days;
  return entries.map((d, i) => ({
    ...d, total: total += d.netCredits, cost: d.grossCredits - d.netCredits,
    label: 'at' in d ? clock.format(d.at) : date.format(new Date(d.day + 'T12:00:00')),
    x: (i + 1) * 1000 / entries.length,
  }));
});
watch(points, rows => { index.value = rows.length - 1; }, { immediate: true });
const point = computed(() => points.value[index.value]);
const headline = computed(() => daily.value ? point.value.netCredits : point.value.total);
const description = computed(() => {
  const p = point.value;
  const net = tr('Net credits') + ' ' + signed(p.netCredits);
  const details = daily.value
    ? tr('Gross') + ' ' + number(p.grossCredits) + ' · ' + tr('Expenses') + ' ' + number(p.cost)
    : tr('Cumulative net') + ' ' + signed(p.total);
  return [p.label, details, net].join(' · ');
});
const scale = computed(() => {
  let low = 0, high = 0;
  for (const p of points.value) {
    low = Math.min(low, daily.value ? -p.cost : p.total);
    high = Math.max(high, daily.value ? p.grossCredits : p.total);
  }
  return { low, high, span: high - low || 1 };
});
const y = (v: number) => 160 * (scale.value.high - v) / scale.value.span;
const path = computed(() => 'M0 ' + y(0) + points.value.map(p => ' L' + p.x + ' ' + y(p.total)).join(''));
const width = computed(() => 1000 / points.value.length);
function select(e: PointerEvent) {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const position = (e.clientX - rect.left) / rect.width * points.value.length;
  const i = daily.value ? Math.floor(position) : Math.round(position) - 1;
  index.value = Math.max(0, Math.min(points.value.length - 1, i));
}
function move(e: KeyboardEvent) {
  const next = chartDestination(e.key, index.value, points.value.length);
  if (next != null) { e.preventDefault(); index.value = next; }
}
</script>

<template>
  <div class="spread">
    <div class="tabs">
      <button :aria-pressed="!daily" @click="daily = false">{{ $t('Cumulative net') }}</button>
      <button :aria-pressed="daily" @click="daily = true">{{ $t('Income and expenses') }}</button>
    </div>
    <b>{{ point.label }} · {{ $t(daily ? 'Net credits' : 'Cumulative net') }} <span :class="color(headline)">{{ signed(headline) }}</span></b>
  </div>
  <div class="plot" role="slider" tabindex="0" :aria-label="$t(timeline ? 'Battle' : 'Active day')" :aria-valuemin="1"
    :aria-valuemax="points.length" :aria-valuenow="index + 1"
    :aria-valuetext="description"
    @keydown="move" @pointermove="select" @pointerdown="select">
    <svg viewBox="0 -6 1000 172" preserveAspectRatio="none" aria-hidden="true">
      <path v-for="tick in [0, 40, 80, 120, 160]" :key="tick" :d="'M0 ' + tick + 'h1000'" stroke="var(--line)" stroke-dasharray="4 5" />
      <path :d="'M0 ' + y(0) + 'h1000'" stroke="var(--control)" />
      <template v-if="daily">
        <g v-for="p in points" :key="p.x" :opacity="p === point ? 1 : .65">
          <rect :x="p.x - width * .85" :width="width * .7" :y="y(p.grossCredits)" :height="y(0) - y(p.grossCredits)" fill="var(--good)" />
          <rect :x="p.x - width * .85" :width="width * .7" :y="y(0)" :height="y(-p.cost) - y(0)" fill="var(--bad)" />
        </g>
      </template>
      <g v-else :style="{ color: points.at(-1)!.total >= 0 ? 'var(--good)' : 'var(--bad)' }">
        <path :d="path + ' V' + y(0) + ' Z'" fill="currentColor" opacity=".11" />
        <path :d="path" stroke="currentColor" stroke-width="3" vector-effect="non-scaling-stroke" fill="none" />
        <path :d="'M' + point.x + ' 0v160'" stroke="var(--muted)" stroke-dasharray="3 4" />
        <path :d="'M' + point.x + ' ' + y(point.total) + 'h0.01'" stroke="var(--gold)" stroke-width="10" stroke-linecap="round" vector-effect="non-scaling-stroke" />
      </g>
    </svg>
    <span class="max">{{ number(scale.high) }}</span><span class="min">{{ number(scale.low) }}</span>
  </div>
  <div class="spread note">
    <span v-if="points.length > 1">{{ points[0].label }} – {{ points.at(-1)!.label }}</span>
    <span v-if="daily">{{ $t('Gross') }} <b class="positive">{{ number(point.grossCredits) }}</b> · {{ $t('Expenses') }} <b class="negative">{{ signed(-point.cost) }}</b></span>
    <span v-else>{{ $t(timeline ? 'Battle' : 'Active day') }} · {{ $t('Net credits') }} <b :class="color(point.netCredits)">{{ signed(point.netCredits) }}</b></span>
  </div>
</template>

<style scoped>
.plot { flex: 1; min-height: 172px; margin: 15px 6px 12px; position: relative; cursor: crosshair; }
.plot svg { position: absolute; width: 100%; height: 100%; overflow: visible; }
.plot span { position: absolute; left: 0; background: var(--card); color: var(--muted); font-size: 12px; padding-right: 5px }
.max { top: -6px }
.min { bottom: -6px }
.tabs button { padding: 0 8px }
@media (max-width: 480px) { .tabs button { font-size: 12px; padding: 0 4px } }
</style>
