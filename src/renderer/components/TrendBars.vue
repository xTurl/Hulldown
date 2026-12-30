<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { number } from '../utils/format';
import { chartDestination } from './trend-values';

export interface TrendBar {
  id: string;
  amount: number | null;
  date: string;
  label: string;
  detail: string;
  to: RouteLocationRaw;
  partial?: boolean;
}

const props = defineProps<{ bars: TrendBar[]; metric: string; signed?: boolean; ceiling?: number }>();
const current = defineModel<string>();
const scroller = ref<HTMLElement>();
const high = computed(() => Math.max(props.ceiling ?? 0, ...props.bars.map((b) => b.amount ?? 0)));
const low = computed(() => Math.min(0, ...props.bars.map((b) => b.amount ?? 0)));
const span = computed(() => high.value - low.value || 1);
const percent = (n: number) => (100 * (n - low.value)) / span.value;
const ticks = computed(() => {
  const values = [low.value, high.value];
  if (low.value < 0 && high.value > 0) values.push(0);
  else if (span.value >= 2) values.push(Math.round((low.value + high.value) / 2));
  return [...new Set(values)].filter((n) => n === 0 || Math.abs(n) / span.value > 0.1);
});
const active = computed(() => props.bars.find((b) => b.id === current.value) ?? props.bars.at(-1));
const focused = ref<string>();
const tabStop = computed(() => props.bars.find((b) => b.id === focused.value)?.id ?? props.bars.at(-1)?.id);
function hover(id?: string) {
  if (!scroller.value?.matches(':focus-within')) current.value = id;
}
function focusBar(id: string) {
  focused.value = id;
  current.value = id;
}
function move(event: KeyboardEvent, index: number) {
  const destination = chartDestination(event.key, index, props.bars.length);
  if (destination == null) return;
  event.preventDefault();
  scroller.value?.querySelectorAll('a')[destination]?.focus();
}
function showLatest() {
  if (scroller.value) scroller.value.scrollLeft = scroller.value.scrollWidth;
}
onMounted(showLatest);
watch(() => props.bars.at(-1)?.id, showLatest, { flush: 'post' });
</script>

<template>
  <div class="trend-plot">
    <div
      v-for="tick in ticks"
      :key="tick"
      class="rule"
      :class="{ zero: tick === 0 }"
      :style="{ bottom: percent(tick) + '%' }"
    >
      <span>{{ number(tick) }}</span>
    </div>
    <div ref="scroller" class="bars" role="group" :aria-label="$t('Use arrow keys, Home or End. Press Enter to review battles.')">
      <router-link
        v-for="(b, index) in bars"
        :key="b.id"
        :to="b.to"
        :tabindex="b.id === tabStop ? 0 : -1"
        @keydown="move($event, index)"
        :aria-label="b.detail + ' · ' + metric + ' ' + b.label"
        :title="b.detail + ' · ' + metric + ' ' + b.label"
        :class="{ selected: active?.id === b.id }"
        @mouseenter="hover(b.id)"
        @mouseleave="hover()"
        @focus="focusBar(b.id)"
        @blur="current = undefined"
      >
        <span
          v-if="b.amount != null"
          class="column"
          :class="{ positive: signed && b.amount > 0, negative: b.amount < 0, partial: b.partial }"
          :style="{
            bottom: percent(Math.min(0, b.amount)) + '%',
            height: (Math.abs(b.amount) / span) * 100 + '%',
          }"
        />
        <span v-else class="unknown">?</span>
      </router-link>
    </div>
  </div>
  <div class="foot note">
    <span>{{ bars[0]?.date }}</span>
    <div v-if="active" class="readout">
      <span class="metric-label">{{ metric }}</span>
      <strong :class="{ negative: signed && (active.amount ?? 0) < 0 }">{{ active.label }}</strong>
      <span>{{ active.detail }}</span>
    </div>
    <span>{{ bars.at(-1)?.date }}</span>
  </div>
</template>

<style scoped>
.trend-plot {
  position: relative;
  margin: 24px 8px 0 84px;
  height: clamp(82px, 14vh, 165px);
}
.rule {
  height: 1px;
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px dashed var(--control);
}
.rule.zero {
  border-top: 1px solid var(--control);
}
.rule span {
  font-size: 12px;
  position: absolute;
  right: calc(100% + 10px);
  top: -9px;
  color: var(--muted);
}
.bars {
  position: relative;
  display: flex;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
}
.bars a {
  position: relative;
  flex: 1;
  min-width: 16px;
  display: flex;
  align-items: end;
  justify-content: center;
  outline-offset: -2px;
}
.column {
  position: absolute;
  width: 62%;
  max-width: 48px;
  min-height: 2px;
  background-color: var(--bar);
  background-image: linear-gradient(transparent, #111b304f);
  border-radius: 3px;
  box-shadow: inset 0 2px 0 #ffffff35;
}
.column.positive {
  background-color: var(--good);
}
.column.negative {
  background-color: var(--bad);
}
.column.partial {
  background-image: repeating-linear-gradient(45deg, transparent 0 4px, #141f2870 4px 7px);
}
.selected {
  background: linear-gradient(transparent, var(--gold-bg));
  box-shadow: inset 0 -2px var(--gold);
}
.selected .column:not(.positive, .negative) {
  background-color: var(--gold);
}
.unknown {
  color: var(--faint);
}
.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  margin: 12px 6px 0 84px;
}
.readout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 12px;
}
.readout strong {
  font: 800 24px/1.1 var(--display);
  color: var(--gold);
}
.readout strong.negative { color: var(--bad); }
.foot > span { white-space: nowrap; }
@media (max-width: 860px) {
  .foot { margin-left: 0; justify-content: center; }
  .foot > span { display: none; }
}
</style>
