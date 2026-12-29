<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SupportReview, SupportLoss } from '../../shared/utils/replay-support';
import { supportRadius } from '../../shared/utils/replay-positions';
import { duration, number } from '../utils/format';
import { tr } from '../i18n';
import Icon from './Icon.vue';

const props = defineProps<{ change: SupportReview; decision: number; time: number }>();
defineEmits<{ jump: [time: number]; play: [from: number, to: number] }>();
const open = ref(props.time === props.decision);
watch(() => props.time === props.decision, active => { if (active) open.value = true; });
const descriptions: Record<SupportLoss['cause'], string> = {
  player: 'You pulled away from {0}',
  ally: 'Allied vehicles moved away · {0}',
  retreat: 'Fell back towards your start · {0}',
  destroyed: 'Destroyed · {0}',
  split: 'Left the circle · {0}',
};
const steps = computed(() => {
  const { count, together, changedAt, losses, hit, threat } = props.change;
  const rows: { time: number; label: string; nearby?: number }[] = [
    { time: together, label: tr('Allies within {0} m', supportRadius), nearby: count },
  ];
  for (const loss of losses) {
    const label = tr(descriptions[loss.cause], loss.tanks.join(', '));
    if (rows.at(-1)!.time === loss.time) rows.at(-1)!.label += ' · ' + label;
    else rows.push({ time: loss.time, label, nearby: loss.nearby });
  }
  if (rows.at(-1)!.time !== changedAt) rows.push({ time: changedAt, label: tr('No allies recorded within {0} m', supportRadius), nearby: 0 });
  if (props.decision > changedAt && threat) rows.push({ time: props.decision, label: tr('Enemy in {0}', threat) });
  if (hit) rows.push({ time: hit.time, label: hit.name + ' · −' + number(hit.lost) + ' HP' });
  return rows;
});
</script>

<template>
  <section class="history">
    <div class="spread">
      <button class="toggle" :aria-expanded="open" @click="open = !open">
        <Icon name="chev" :class="{ 'rotate-90': open }" />{{ $t('Support over time') }}
        <span>{{ change.count }} → {{ change.remaining }}</span>
      </button>
      <button class="action chosen" @click="open = true; $emit('play', change.together, decision)">
        <Icon name="play" />{{ $t('Watch change') }}
      </button>
    </div>
    <div v-if="open" class="sequence">
      <button v-for="(step, i) of steps" :key="i" :aria-pressed="time === step.time" @click="$emit('jump', step.time)">
        <b>{{ step.time < 1 ? '0:00' : duration(Math.floor(step.time)) }}</b>
        <i :class="{ damage: step.time === change.hit?.time }" /><span>{{ step.label }}</span>
        <strong v-if="step.nearby != null" class="note">{{ $t('Nearby · {0}', step.nearby) }}</strong>
      </button>
    </div>
  </section>
</template>

<style scoped>
.history { border-block: 1px solid var(--line); margin-bottom: 12px; }
.spread { gap: 0 8px; flex-wrap: wrap; }
button { min-height: 44px; text-align: left; }
.toggle { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: bold; }
.toggle span { color: var(--good); white-space: nowrap; margin-left: 4px; }
.sequence { padding-bottom: 5px; }
.sequence button { display: grid; width: 100%; padding: 3px 8px; align-items: center; gap: 8px; grid-template-columns: 3em 12px 1fr auto; font-size: 13px; }
.sequence strong { white-space: nowrap; font-size: 12px; }
.sequence button:hover { background: var(--sub); }
.sequence button[aria-pressed=true] { color: var(--gold); background: var(--gold-bg); }
.sequence b { font-variant-numeric: tabular-nums; }
.sequence i { position: relative; height: 100%; display: grid; place-items: center; }
.sequence i::before { content: ''; width: 1px; background: var(--control); position: absolute; inset-block: -3px; }
.sequence button:first-child i::before { top: 50%; }
.sequence button:last-child i::before { bottom: 50%; }
.sequence i::after { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--good); z-index: 1; }
.sequence .damage::after { background: var(--bad); }
</style>
