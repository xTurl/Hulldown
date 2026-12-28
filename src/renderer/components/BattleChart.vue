<script setup lang="ts">
import { tr } from '../i18n';
import { battleStatus } from '../utils/battleStatus';
import { useScanStore } from '../stores/scan';
import { computed, ref } from 'vue';
import type { BattleRecord, SessionReview } from '../../shared/types';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { clock, number } from '../utils/format';
import { chartDestination } from './trend-values';
const scan = useScanStore();
const props = defineProps<{ review: SessionReview; highlight: number | null; evidence: number[] }>();
const emit = defineEmits<{ open: [b: BattleRecord]; focus: [id: number | null] }>();
const metric = ref<'damage' | 'assist'>('damage');
const field = computed(() => (metric.value === 'damage' ? 'avgDamage' : 'avgAssist'));
const bars = computed(() => {
  const prior = new Map(
    props.review.comparisons.filter((g) => g.baseline.battles).map((g) => [g.key, g.baseline]),
  );
  return props.review.chart.map((b, i) => {
    const p = prior.get(b.tankKey);
    const mean = p?.[field.value];
    const value = b.result === 'incomplete' ? null : b[metric.value];
    const label =
      `${clock.format(b.playedAt)} · ${b.tankName} · ${normalizeMapName(b.mapName)} · ${value == null ? tr(battleStatus(b, scan.lastScan || Date.now())) : (b.statsEstimated ? '≈ ' : '') + number(value) + ' ' + tr(metric.value)}` +
      (mean != null ? ` · ${number(mean)} ${tr('in prior {0}', p!.battles)}` : '');
    return { b, value, mean, label, ordinal: i + 1 };
  });
});
const max = computed(() => {
  const n = Math.max(1, ...bars.value.map((b) => Math.max(b.mean ?? 0, b.value ?? 0)));
  const unit = 10 ** Math.floor(Math.log10(n));
  return Math.ceil(n / unit) * unit;
});
const active = computed(() => bars.value.find((t) => t.b.id === props.highlight));
const sharedMean = computed(() => {
  const first = bars.value[0];
  return first && bars.value.every(({ b }) => b.tankKey === first.b.tankKey) ? first.mean : undefined;
});
// Hover previews are independent from keyboard selection. The action
// belongs to its keyed bar, never to the last pointer position.
const keyboardId = ref<number>();
const tabStop = computed(() => bars.value.find(t => t.b.id === keyboardId.value)?.b.id ?? bars.value.at(-1)?.b.id);
function move(event: KeyboardEvent, index: number) {
  const destination = chartDestination(event.key, index, bars.value.length);
  if (destination == null) return;
  event.preventDefault();
  const plot = (event.currentTarget as HTMLElement).parentElement;
  plot?.querySelectorAll('button')[destination]?.focus();
}
function hover(id: number, event: MouseEvent) {
  // Moving the mouse must not move the chart's keyboard tab stop.
  if (
    (event.movementX || event.movementY) &&
    !(event.currentTarget as HTMLElement).parentElement?.matches(':focus-within')
  )
    emit('focus', id);
}
</script>
<template>
  <section class="chart">
    <div class="spread">
      <h3 class="section-title">{{ metric === 'damage' ? $t('Damage') : $t('Assist') }} {{ $t('by battle') }}</h3>
      <span class="note legend" v-if="bars.some((t) => t.mean != null)"
        ><i /> {{ $t('Prior average') }}<span> {{ $t('· up to 30 per tank') }}</span></span
      >
      <div class="tabs ml-auto">
        <button :aria-pressed="metric === 'damage'" @click="metric = 'damage'">{{ $t('Damage') }}</button
        ><button :aria-pressed="metric === 'assist'" @click="metric = 'assist'">{{ $t('Assist') }}</button>
      </div>
    </div>
    <div
      class="plot"
      role="group"
      :aria-label="$t('Battle reports. Use left and right arrows, Home or End. Press Enter to open.')"
    >
      <i v-if="sharedMean != null" class="reference" :style="{ bottom: (sharedMean / max) * 100 + '%' }" />
      <div v-for="k in [0, 0.5, 1]" :key="k" class="tick" :style="{ bottom: k * 100 + '%' }">
        <span>{{ number(k * max) }}</span>
      </div>
      <button
        v-for="({ b, value, mean, label, ordinal }, index) in bars"
        :key="b.id"
        :tabindex="b.id === tabStop ? 0 : -1"
        :aria-label="ordinal + ' ' + label + (evidence.includes(b.id) ? $t(' · Coach pick') : '')"
        :aria-current="b.id === highlight || undefined"
        @keydown="move($event, index)"
        :class="{ active: b.id === highlight, proof: evidence.includes(b.id) }"
        @mousemove="hover(b.id, $event)"
        @focus="keyboardId = b.id; $emit('focus', b.id)"
        @click="$emit('open', b)"
      >
        <span
          v-if="value != null"
          class="bar"
          :class="{ above: mean != null && value >= mean, estimated: b.statsEstimated, unknown: mean == null }"
          :style="{ height: (value / max) * 100 + '%' }"
          ><b v-if="bars.length <= 10">{{ b.statsEstimated ? '≈' : '' }}{{ number(value) }}</b></span
        >
        <span v-else class="dim">?</span>
        <i v-if="mean != null && sharedMean == null" :style="{ bottom: (mean / max) * 100 + '%' }" />
        <span v-if="evidence.includes(b.id)" class="diamond" aria-hidden="true">◇</span>
        <small>{{ ordinal }}</small>
      </button>
    </div>
    <div class="note legend foot" aria-live="polite">
      <span class="truncate" v-if="active" :title="active.label"
        >{{ active.label }}
        {{ active.mean == null ? $t(' · No baseline') : '' }}
      </span>
      <span v-else-if="highlight != null">{{ $t('Selected battle is outside the latest 30.') }}</span>
      <span v-if="bars.some((t) => t.b.statsEstimated)">{{ $t('≈ Counter estimate') }}</span>
      <span v-if="bars.some((t) => evidence.includes(t.b.id))">{{ $t('◇ Coach picks') }}</span>
      <span v-if="review.count > 30" class="ml-auto">{{ $t('Latest 30') }}</span>
    </div>
  </section>
</template>
<style scoped>
.chart {
  border-bottom: 1px solid var(--line);
}
.legend {
  display: flex;
  align-items: center;
  font-size: 12px;
  gap: 8px;
}
.legend i {
  width: 18px;
  height: 2px;
  background: var(--fg);
}
.spread .legend {
  gap: 5px;
}
.plot {
  position: relative;
  display: flex;
  margin: 18px 4px 30px 44px;
  height: clamp(90px, 13vh, 164px);
  isolation: isolate;
}
.plot button {
  position: relative;
  display: flex;
  align-items: end;
  justify-content: center;
  flex: 1;
}
.bar {
  width: 58%;
  min-height: 2px;
  max-width: 48px;
  border-radius: 2px 2px 0 0;
  background-color: var(--below, #79a6ba);
  position: relative;
  transition: height 0.25s ease;
}
.bar.estimated {
  background-image: repeating-linear-gradient(45deg, transparent 0 4px, #141f2870 4px 7px);
}
.bar.above {
  background-color: var(--good);
}
[data-theme='light'] .bar {
  --below: #487185;
}
.bar.unknown {
  background-color: transparent;
  border: 2px solid var(--muted);
}
.active .bar:not(.unknown) {
  background-color: var(--accent);
  border: 1px solid var(--gold);
}
.bar b {
  position: absolute;
  bottom: calc(100% + 1px);
  left: 50%;
  transform: translateX(-50%);
  color: var(--fg);
  font-size: 11px;
  line-height: 1.2;
  z-index: 2;
  background: var(--surface);
  padding-inline: 2px;
}
.reference {
  position: absolute;
  inset-inline: 0;
  pointer-events: none;
  z-index: 1;
  border-top: 2px dashed var(--fg);
  filter: drop-shadow(0 1px 1px var(--surface));
}
.foot {
  min-height: 26px;
  gap: 14px;
}
.foot span:not(.truncate) {
  flex-shrink: 0;
}
.tick {
  position: absolute;
  height: 1px;
  background: var(--line);
  width: 100%;
  z-index: -1;
}
.tick span {
  position: absolute;
  right: calc(100% + 8px);
  top: -9px;
  font-size: 12px;
  color: var(--muted);
}
button i {
  position: absolute;
  height: 2px;
  background: var(--fg);
  box-shadow: 0 1px 2px #1119;
  width: 76%;
  max-width: 60px;
}
small {
  position: absolute;
  top: calc(100% + 10px);
  font-size: 12px;
  color: var(--muted);
}
.proof small {
  color: var(--fg);
  font-weight: bold;
}
.diamond {
  position: absolute;
  top: calc(100% + 1px);
  line-height: 11px;
  font-size: 11px;
  color: var(--fg);
}
.active {
  background: var(--gold-bg);
  box-shadow: inset 0 -2px var(--gold);
}
.active small {
  color: var(--gold);
  font-weight: 700;
}
@media (max-width: 1180px) {
  .spread .legend span {
    display: none;
  }
}
@media (max-height: 640px) {
  .plot {
    height: 54px;
    margin: 15px 4px 28px 40px;
  }
  .foot {
    min-height: 22px;
  }
}
</style>
