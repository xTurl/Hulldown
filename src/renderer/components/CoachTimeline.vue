<script setup lang="ts">
import TankLabel from './TankLabel.vue';
import { mapLabel, tr } from '../i18n';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { BattleRecord } from '../../shared/types';
import { clock, date, duration, number } from '../utils/format';
import { attempt } from '../../shared/utils/training';
import { attemptLabel, completion, type Goal } from '../utils/drill';
import Icon from './Icon.vue';

const props = defineProps<{ battles: BattleRecord[]; total?: number; goal: Goal; highlight: number | null }>();
defineEmits<{ open: [battle: BattleRecord]; focus: [id: number | null] }>();
const plot = ref<HTMLElement>();
const capacity = ref(12);
const page = ref(0);
let resize: ResizeObserver;
onMounted(() => {
  resize = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width > 0) capacity.value = Math.max(1, Math.floor(entry.contentRect.width / 44));
  });
  resize.observe(plot.value!);
});
onUnmounted(() => resize.disconnect());

const names = {
  opening: 'Time alive',
  damage: 'Damage',
  assist: 'Assist',
  accuracy: 'Direct hit rate',
  penetration: 'Penetration rate',
};
const bars = computed(() =>
  props.battles.map((b, index) => {
    const value = attempt(b, props.goal);
    const met = completion(b, props.goal);
    const label = `${b.tankName} · ${mapLabel(b.mapName)} · ${attemptLabel(b, props.goal)} · ${tr(met === null ? 'Unscored' : met ? 'Met' : 'Missed')} · ${number(b.damage)} ${tr('dmg')}`;
    return { b, label, order: index + 1, value, met };
  }),
);
const scale = computed(() => {
  if (props.goal.kind === 'accuracy' || props.goal.kind === 'penetration') return 100;
  const max = Math.max(props.goal.target * 1.25, ...bars.value.map((x) => x.value ?? 0));
  const unit = props.goal.kind === 'opening' ? 60 : max > 500 ? 500 : 10;
  return Math.ceil(max / unit) * unit;
});
const ticks = computed(() => {
  const ratio = props.goal.target / scale.value;
  return [ratio > 0.18 ? 0 : null, props.goal.target, ratio < 0.82 ? scale.value : null].filter((v) => v != null);
});
function tick(n: number) {
  const k = props.goal.kind;
  return k === 'opening'
    ? n
      ? duration(n)
      : '0:00'
    : number(n) + (k === 'accuracy' || k === 'penetration' ? '%' : '');
}
const pages = computed(() => Math.ceil(bars.value.length / capacity.value));
const visible = computed(() => {
  const end = bars.value.length - page.value * capacity.value;
  return bars.value.slice(Math.max(0, end - capacity.value), end);
});
watch(pages, (n) => {
  page.value = Math.min(page.value, Math.max(0, n - 1));
});
const active = computed(() => visible.value.find(({ b }) => b.id === props.highlight));
</script>

<template>
  <section class="timeline" :aria-label="$t(names[goal.kind]) + $t(' by battle')">
    <div class="spread">
      <h3 class="section-title">{{ $t(names[goal.kind]) }} · <TankLabel :image-key="goal.key" :name="goal.name" /></h3>
      <div class="tools">
        <button
          v-if="pages > 1"
          class="action"
          :aria-label="$t('Earlier battles')"
          :disabled="page + 1 >= pages"
          @click="page++"
        >
          <Icon class="rotate-180" name="chev" />
        </button>
        <span class="note">
          {{ visible[0]?.order }}<span v-if="visible.length > 1">–{{ visible.at(-1)?.order }}</span> {{ $t('of') }}
          {{ battles.length }}
        </span>
        <button v-if="pages > 1" class="action" :aria-label="$t('Later battles')" :disabled="!page" @click="page--">
          <Icon name="chev" />
        </button>
      </div>
    </div>
    <div ref="plot" class="plot">
      <div
        v-for="s of ticks"
        :key="s"
        class="axis"
        :class="{ threshold: s === goal.target }"
        :style="{ bottom: (s / scale) * 100 + '%' }"
      >
        <span>{{ tick(s) }}</span>
      </div>
      <button
        v-for="{ b, label, order, met, value } of visible"
        :key="b.id"
        :class="{ selected: highlight === b.id }"
        :aria-label="`${$t('Open battle')} ${order}. ${label}. ${date.format(b.playedAt)} ${clock.format(b.playedAt)}`"
        @focus="$emit('focus', b.id)"
        @blur="$emit('focus', null)"
        @mouseenter="$emit('focus', b.id)"
        @mouseleave="$emit('focus', null)"
        @click="$emit('open', b)"
      >
        <i
          v-if="value != null"
          :class="{ early: met === false, survived: met }"
          :style="{ height: (value / scale) * 100 + '%' }"
        />
        <span v-else class="dim">?</span>
        <small>{{ met == null ? '?' : met ? '✓' : '×' }} {{ order }}</small>
      </button>
    </div>
    <div class="legend note">
      <span class="early">{{ $t('× Below target') }}</span>
      <span class="survived">{{ $t('✓ Met') }}</span>
      <b class="text-gold">{{ $t('Target ·') }} {{ tick(goal.target) }}</b>
      <span v-if="total && total > battles.length">{{ $t('Latest {0} of {1} matching reports', battles.length, total) }}</span>
    </div>
    <p class="readout note" aria-live="polite">
      {{ active ? active.label : $t('Select a battle to open its debrief.') }}
    </p>
  </section>
</template>

<style scoped>
.timeline {
  min-width: 0;
}
.tools {
  gap: 5px;
}
.action {
  min-height: 44px;
  width: 44px;
}
.plot {
  display: flex;
  position: relative;
  margin: 20px 4px 30px 45px;
  height: clamp(110px, 16vh, 185px);
  isolation: isolate;
}
.axis {
  position: absolute;
  width: 100%;
  border-top: 1px solid var(--line);
  z-index: -1;
}
.axis span {
  white-space: nowrap;
  position: absolute;
  right: calc(100% + 10px);
  top: -10px;
  font-size: 12px;
  color: var(--muted);
}
.threshold {
  border-top: 1px dashed var(--control);
}
.threshold span {
  color: var(--gold);
  font-weight: 700;
}
.plot button {
  flex: 1;
  position: relative;
  display: flex;
  justify-content: center;
  align-items: flex-end;
}
.plot button.selected {
  background: var(--gold-bg);
}
.plot button small {
  position: absolute;
  top: calc(100% + 4px);
  font-size: 12px;
  color: var(--muted);
}
.plot button.selected small {
  color: var(--gold);
}
.plot i {
  background: var(--bar);
  min-height: 2px;
  width: 55%;
  max-width: 44px;
  border-radius: 2px 2px 0 0;
  transition: height 0.2s ease;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 18px;
  font-size: 12px;
}
.legend span {
  display: flex;
  align-items: center;
  gap: 6px;
}
.legend span:nth-child(-n + 2)::before {
  content: '';
  width: 10px;
  height: 10px;
  border-radius: 1px;
  background: var(--bar);
}
.plot .early,
.legend span.early::before {
  background: var(--bad);
}
.plot .survived,
.legend span.survived::before {
  background: var(--good);
}
.readout {
  margin-top: 10px;
  color: var(--fg);
  min-height: 1.5em;
}
</style>
