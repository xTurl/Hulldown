<script setup lang="ts">
import TankTier from './TankTier.vue';
import MasteryBadge from './MasteryBadge.vue';
import NationFlag from './NationFlag.vue';
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import type { SessionTank } from '../../shared/types';
import { fieldVehicleById } from '../data/field-vehicles';
import { number } from '../utils/format';
import { tr, noun } from '../i18n';
import Icon from './Icon.vue';
import TankThumbnail from './TankThumbnail.vue';
import WnxValue from './WnxValue.vue';

const props = defineProps<{ tanks: SessionTank[]; selected?: string }>();
defineEmits<{ select: [key: string] }>();
const catalogue = (t: SessionTank) => t.tankId ? fieldVehicleById.get(t.tankId) : undefined;
const strip = ref<HTMLElement>(), track = ref<HTMLElement>();
const width = ref(0), left = ref(0);
const gap = 7, controls = 96;
const minWidth = computed(() => props.tanks.some(t => t.starts >= 100) ? 256 : 224);
const fit = (space: number) => Math.max(1, Math.floor((space + gap) / (minWidth.value + gap)));
const scrollable = computed(() => props.tanks.length > fit(width.value));
const columns = computed(() => scrollable.value ? fit(width.value - controls - gap) : props.tanks.length);
const last = computed(() => left.value + columns.value >= props.tanks.length);
const range = computed(() => columns.value === 1 ? number(left.value + 1)
  : number(left.value + 1) + '–' + number(left.value + columns.value));
// Keep the scroll snap targets in place but only render details for the
// current page and its neighbours, including during a keyboard page change.
const nearby = (index: number) => index >= left.value - columns.value && index < left.value + 2 * columns.value;
function measure() {
  const el = track.value;
  if (el) left.value = Math.max(0, Math.min(props.tanks.length - columns.value,
    Math.round(el.scrollLeft * columns.value / (el.clientWidth + gap))));
}
function move(direction: number) {
  const el = track.value;
  if (el) el.scrollBy({ left: direction * (el.clientWidth + gap) });
}
const observer = new ResizeObserver(([entry]) => { width.value = entry.contentRect.width; });
onMounted(() => {
  observer.observe(strip.value!);
  width.value = strip.value!.clientWidth;
});
onBeforeUnmount(() => observer.disconnect());
function reveal(index: number) {
  const el = track.value;
  if (el && index >= 0) {
    const size = (el.clientWidth + gap) / columns.value;
    const first = Math.round(el.scrollLeft / size);
    if (index < first || index >= first + columns.value)
      el.scrollTo({ left: Math.floor(index / columns.value) * (el.clientWidth + gap), behavior: 'instant' });
  }
  measure();
}
watch([width, () => props.tanks, () => props.selected], () => {
  reveal(props.tanks.findIndex(t => t.key === props.selected));
}, { flush: 'post' });

function focusIndex(index: number) {
  if (index < 0 || index >= props.tanks.length) return;
  reveal(index);
  (track.value?.children[index] as HTMLButtonElement | undefined)?.focus({ preventScroll: true });
}
function focusTank(key: string) {
  focusIndex(props.tanks.findIndex(t => t.key === key));
}
defineExpose({ focusTank });

function label(t: SessionTank) {
  const coverage = t.wnxRated < t.starts ? ' · WNX ' + t.wnxRated + '/' + t.starts : '';
  return [t.name, number(t.starts) + ' ' + noun(t.starts, 'battle'),
    ...(t.starts > t.battles ? [(t.starts - t.battles) + ' ' + tr('unresolved')] : []),
    props.selected === t.key ? tr('Show all tanks') : tr('Filter by this tank')].join(' · ') + coverage;
}
</script>

<template>
  <section ref="strip" class="strip" :class="{ compact: width > 0 && width < minWidth + gap + controls }"
    :style="{ '--gap': gap + 'px', '--columns': columns, '--controls': controls + 'px' }">
    <div ref="track" class="track" @scroll.passive="measure">
      <button v-for="(t, i) of tanks" :key="t.key" class="vehicle" :title="nearby(i) ? label(t) : t.name" :aria-pressed="t.key === selected"
        :tabindex="i >= left && i < left + columns ? 0 : -1"
        @keydown.left.prevent="focusIndex(i - 1)" @keydown.right.prevent="focusIndex(i + 1)"
        @keydown.home.prevent="focusIndex(0)" @keydown.end.prevent="focusIndex(tanks.length - 1)"
        @click="$emit('select', t.key)">
        <template v-if="nearby(i)">
          <span class="title">
            <span class="name">
              <TankTier :tier="t.tier" :image-key="t.key" :tank-id="t.tankId" class="tier" />
              {{ t.name }}
            </span>
            <MasteryBadge :rank="t.bestMastery" :size="20" best />
            <span v-if="t.battles" class="balance">
              <span class="win">{{ t.wins }}{{ $t('W') }}</span>
              <span class="loss">{{ t.losses }}{{ $t('L') }}</span>
              <span v-if="t.draws">{{ t.draws }}{{ $t('D') }}</span>
            </span>
            <span v-if="t.starts > t.battles" class="pending" :title="$t('unresolved')">{{ t.starts - t.battles }}?</span>
          </span>
          <NationFlag class="flag" :image-key="t.key" backdrop />
          <TankThumbnail class="model" :image-key="t.key" :type="t.type ?? catalogue(t)?.type" />
          <span class="score">
            <WnxValue :value="t.wnx" :estimated="t.wnxEstimated" :fallback="t.wnxFallback" />
            <small>WNX <template v-if="t.wnxRated && t.wnxRated < t.starts">{{ t.wnxRated }}/{{ t.starts }}</template></small>
          </span>
          <span class="averages">
            <span :title="$t('Avg. damage')"><Icon name="damage" /><span class="sr-only">{{ $t('Avg. damage') }}</span>{{ t.battles ? number(t.avgDamage) : '—' }}</span>
            <span :title="$t('Avg. assist')"><Icon name="assist" /><span class="sr-only">{{ $t('Avg. assist') }}</span>{{ t.battles ? number(t.avgAssist) : '—' }}</span>
          </span>
        </template>
      </button>
    </div>
    <div v-if="scrollable" class="controls">
      <span role="status">{{ range }} {{ $t('of') }} {{ number(tanks.length) }}</span>
      <button class="step" :disabled="!left" :aria-label="$t('Previous tanks')" @click="move(-1)">
        <Icon name="chev" class="rotate-180" />
      </button>
      <button class="step" :disabled="last" :aria-label="$t('Next tanks')" @click="move(1)">
        <Icon name="chev" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.strip { display: flex; gap: var(--gap); margin-top: 8px; }
.track {
  display: flex;
  flex: 1;
  gap: var(--gap);
  min-width: 0;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scrollbar-width: none;
}
.vehicle {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(61px, auto);
  grid-template-rows: 22px 47px;
  gap: 0 8px;
  align-items: center;
  flex: 0 0 calc((100% + var(--gap)) / var(--columns) - var(--gap));
  min-width: 0;
  scroll-snap-align: start;
  border-radius: 7px;
  padding: 4px 11px 5px;
  background: linear-gradient(110deg, var(--card-hover), transparent 58%), var(--card);
  border: 1px solid var(--line);
  cursor: pointer;
  text-align: left;
}
.track:only-child .vehicle { max-width: 280px; }
/* Measure the final card width immediately even with reduced motion. */
.strip, .track, .vehicle, .controls { transition-property: background-color, color, border-color; }
.vehicle:focus-visible { outline-offset: -3px; }
.vehicle:hover { border-color: var(--gold-dim); }
.vehicle[aria-pressed=true] {
  border-color: var(--gold);
  background: linear-gradient(110deg, var(--gold-bg), transparent), var(--card);
  box-shadow: inset 0 -2px var(--gold);
}
.title { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; font-weight: 700; }
.name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-right: auto; }
.tier { margin-right: 4px; color: var(--gold); font: 800 16px var(--display); }
.balance, .pending { display: flex; gap: 6px; font-size: 12px; color: var(--muted); }
.pending { color: var(--gold); }
.flag, .model { grid-area: 2 / 1; }
.flag {
  align-self: stretch;
  max-width: 116px;
  margin: 0 -6px -5px -11px;
  border-bottom-left-radius: 6px;
  overflow: hidden;
  opacity: .52;
  mask-image: linear-gradient(to right, #000 12%, #000b 48%, transparent),
    linear-gradient(to bottom, transparent, #000 24%);
  mask-composite: intersect;
}
.model { position: relative; width: 100%; max-width: 104px; height: 48px; }
.score { text-align: center; font-size: 15px; }
.score small { display: block; color: var(--muted); font-size: 10px; font-weight: 700; margin-top: 1px; }
.averages { display: grid; gap: 2px; font-weight: 700; font-size: 13px; }
.averages > span { display: flex; gap: 6px; align-items: center; }
.averages svg { width: 15px; height: 15px; color: var(--muted); }
.controls {
  display: grid;
  grid-template-columns: 1fr 1fr;
  column-gap: 4px;
  width: var(--controls);
  color: var(--muted);
  font-size: 12px;
  text-align: center;
  align-items: center;
}
.controls span { grid-column: span 2; font-variant-numeric: tabular-nums; }
.step { background: var(--card); border: 1px solid var(--line); border-radius: 6px; height: 44px; color: var(--fg); }
.step svg { width: 18px; margin: auto; }
.step:disabled { opacity: .45; }
.step:enabled:hover { background: var(--card-hover); color: var(--gold); }
.compact { flex-direction: column; }
.compact .track { flex: auto; }
.compact .controls { width: 100%; grid-template-columns: 1fr 44px 44px; }
.compact .controls span { grid-column: auto; text-align: left; }
@media (prefers-reduced-motion: no-preference) {
  .track { scroll-behavior: smooth; }
}
</style>
