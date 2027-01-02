<script setup lang="ts">
import TankTier from './TankTier.vue';
import { mapLabel, tr } from '../i18n';
import { battleStatus } from '../utils/battleStatus';
import { useScanStore } from '../stores/scan';
import { computed, nextTick, onActivated, ref } from 'vue';
import type { BattleRecord, SessionReview } from '../../shared/types';
import { clock, number, signed } from '../utils/format';
import { chartDestination } from './trend-values';
import TankThumbnail from './TankThumbnail.vue';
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
      `${clock.format(b.playedAt)} · ${b.tankName} · ${mapLabel(b.mapName)} · ${value == null ? tr(battleStatus(b, scan.lastScan || Date.now())) : (b.statsEstimated ? '≈ ' : '') + number(value) + ' ' + tr(metric.value)}` +
      (mean != null ? ` · ${number(mean)} ${tr('in prior {0}', p!.battles)}` : '');
    const difference = value != null && mean != null && !b.statsEstimated ? value - mean : null;
    return { b, value, mean, difference, priorCount: p?.battles, label, ordinal: i + 1 };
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
let opener: HTMLButtonElement | null = null;
function open(event: MouseEvent, battle: BattleRecord) {
  opener = event.currentTarget as HTMLButtonElement;
  emit('open', battle);
}
onActivated(async () => {
  if (!opener) return;
  await nextTick();
  // Bars are keyed by battle ID. A removed battle must not select its replacement.
  if (opener.isConnected) {
    opener.focus({ preventScroll: true });
    opener.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  opener = null;
});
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
    <div class="series">
      <div class="spread">
        <h3 class="section-title">{{ metric === 'damage' ? $t('Damage') : $t('Assist') }} {{ $t('by battle') }}</h3>
        <div class="tabs segmented ml-auto">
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
          @click="open($event, b)"
        >
          <span
            v-if="value != null"
            class="bar"
            :class="{ above: mean != null && value >= mean, estimated: b.statsEstimated, unknown: mean == null }"
            :style="{ height: (value / max) * 100 + '%' }"
            ><b v-if="bars.length <= 10 || b.id === highlight" :class="{ current: b.id === highlight }">{{ b.statsEstimated ? '≈' : '' }}{{ number(value) }}</b></span
          >
          <span v-else class="dim">?</span>
          <i v-if="mean != null && sharedMean == null" :style="{ bottom: (mean / max) * 100 + '%' }" />
          <span v-if="evidence.includes(b.id)" class="diamond" aria-hidden="true">◇</span>
          <small>{{ ordinal }}</small>
        </button>
      </div>
      <div class="note legend">
        <span v-if="bars.some((t) => t.mean != null)"><i /> {{ $t('Prior average') }} {{ $t('· up to 30 per tank') }}</span>
        <span v-if="bars.some((t) => t.b.statsEstimated)">{{ $t('≈ Counter estimate') }}</span>
        <span v-if="bars.some((t) => evidence.includes(t.b.id))">{{ $t('◇ Coach picks') }}</span>
        <span v-if="review.count > 30" class="ml-auto">{{ $t('Latest 30') }}</span>
      </div>
    </div>
    <div class="preview" aria-live="polite" aria-atomic="true">
      <template v-if="active">
        <div class="spread metric-label">
          <span>{{ $t('Battle {0}', active.ordinal) }} · {{ clock.format(active.b.playedAt) }}</span>
          <b :class="active.b.result">{{ $t(battleStatus(active.b, scan.lastScan || Date.now())) }}</b>
        </div>
        <div class="identity">
          <div>
            <h4><TankTier :image-key="active.b.tankKey" :tank-id="active.b.tankId" :tier="active.b.tankTier" /> {{ active.b.tankName }}</h4>
            <div class="dim">{{ mapLabel(active.b.mapName) }}</div>
          </div>
          <TankThumbnail :image-key="active.b.tankKey" :type="active.b.tankType" />
        </div>
        <div class="score">
          <span class="metric-label">{{ metric === 'damage' ? $t('Damage') : $t('Assist') }}</span>
          <strong>{{ active.value == null ? '—' : (active.b.statsEstimated ? '≈ ' : '') + number(active.value) }}</strong>
          <b v-if="active.difference != null" :class="{ positive: active.difference > 0, negative: active.difference < 0 }">
            {{ signed(active.difference) }}
          </b>
        </div>
        <div class="note">
          {{ active.mean == null || !active.priorCount ? $t('No prior average')
            : $t('Prior average') + ' (' + active.priorCount + ') · ' + number(active.mean) }}
        </div>
      </template>
      <p v-else-if="highlight != null" class="note">{{ $t('Selected battle is outside the latest 30.') }}</p>
    </div>
  </section>
</template>
<style scoped>
.chart {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(258px, 23%, 360px);
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.series {
  padding: 12px var(--panel-pad) 14px;
  container-type: inline-size;
}
.legend {
  display: flex;
  align-items: center;
  font-size: 12px;
  gap: 4px 18px;
  flex-wrap: wrap;
  margin-top: 40px;
}
.legend i {
  display: inline-block;
  vertical-align: middle;
  width: 18px;
  height: 2px;
  margin-right: 3px;
  background: var(--fg);
}
.preview {
  background: linear-gradient(125deg, var(--gold-bg), transparent 82%);
  border-left: 1px solid var(--line);
  border-radius: 0 var(--radius) var(--radius) 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 16px var(--panel-pad);
  overflow-wrap: anywhere;
}
.preview .spread { gap: 4px 8px; }
.identity { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.identity .thumbnail { width: 34%; height: 56px; margin-top: 10px; }
.preview .metric-label { font-size: 11px; }
.preview .tank-tier { font-size: .8em; }
.preview h4 {
  font: 800 clamp(26px, 2.2vw, 36px)/1.1 var(--display);
  margin: 12px 0 3px;
}
.score {
  display: flex;
  align-items: baseline;
  gap: 3px 10px;
  flex-wrap: wrap;
  margin: 16px 0 4px;
  padding-top: 12px;
  border-top: 1px solid var(--control);
}
.score strong {
  font: 800 28px/1 var(--display);
}
.plot {
  position: relative;
  display: flex;
  margin: 24px 4px 0 44px;
  height: clamp(90px, 11.5vh, 156px);
  isolation: isolate;
}
.plot button {
  container-type: inline-size;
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
  border-radius: 4px 4px 0 0;
  background-color: var(--bar);
  background-image: linear-gradient(transparent, #111b304f);
  box-shadow: inset 0 2px 0 #ffffff35;
  position: relative;
  transition: height 0.25s ease;
}
.bar.estimated {
  background-image: repeating-linear-gradient(45deg, transparent 0 4px, #141f2870 4px 7px);
}
.bar.above {
  background-color: var(--good);
}
.bar.unknown {
  background: transparent;
  border: 2px solid var(--muted);
}
.active .bar:not(.unknown) {
  background-color: var(--accent);
  box-shadow: inset 0 2px 0 #ffcc94;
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
  background: var(--card);
  padding: 2px 4px;
  border-radius: 3px;
  white-space: nowrap;
}
.bar b.current {
  background: var(--accent);
  color: var(--ink);
  bottom: calc(100% + 4px);
}
.reference {
  position: absolute;
  inset-inline: 0;
  pointer-events: none;
  z-index: 1;
  border-top: 2px dashed var(--fg);
  filter: drop-shadow(0 1px 1px var(--surface));
}
.tick {
  position: absolute;
  height: 1px;
  border-top: 1px dashed var(--control);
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
  background: linear-gradient(transparent, var(--gold-bg));
  box-shadow: inset 0 -2px var(--gold);
}
.active small {
  color: var(--gold);
  font-weight: 700;
}
@container (max-width: 43px) {
  .bar b { display: none; }
}
@container (max-width: 545px) {
  .spread { gap: 6px; }
  .tabs button { padding-inline: 8px; }
}
@media (max-width: 950px) {
  .chart { grid-template-columns: minmax(0, 1fr); }
  .preview {
    border-left: 0;
    border-top: 1px solid var(--line);
    border-radius: 0 0 var(--radius) var(--radius);
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 12px;
    align-items: center;
  }
  .preview h4 { margin: 4px 0; }
  .identity, .identity > div { display: contents; }
  .identity .thumbnail { display: none; }
  .score { grid-area: 1/2/3/3; margin: 0; padding: 0; border-top: 0; }
}
@media (max-width: 540px) {
  .preview .spread { grid-column: span 2; }
  .score { grid-row: 2/3; }
  .preview .note { grid-column: 2; }
  .plot { margin-right: 12px; }
  .section-title { font-size: 20px; }
  small { font-size: 10px; }
}
@media (max-height: 800px) {
  .plot { height: 80px; }
  .legend { margin-top: 36px; }
  .series { padding-block: 8px; }
}
@media (max-height: 640px) {
  .plot { height: 62px; }
}
</style>
