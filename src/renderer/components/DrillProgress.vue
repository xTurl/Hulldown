<script setup lang="ts">
import { tr } from '../i18n';
import { uiEvent } from '../diagnostics';
import { computed, ref, onDeactivated } from 'vue';
import type { BattleRecord } from '../../shared/types';
import type { DrillRun } from '../../shared/types/drill';
import { summarizeAttempts } from '../../shared/utils/training';
import { attemptLabel, completion, criterion, verdict } from '../utils/drill';
import { clock, date, number, signed } from '../utils/format';
import BattleDebriefModal from './BattleDebriefModal.vue';

const props = defineProps<{ run: DrillRun; compact?: boolean }>();
const goal = computed(() => props.run.goal);
const prior = computed(() => props.run.reference);
const result = computed(() => summarizeAttempts(props.run.battles, goal.value));
const passed = computed(() => (result.value?.met ?? 0) >= 4);
const ceiling = computed(() => (result.value ? result.value.met + 5 - result.value.count : 5));
const slots = computed(() =>
  Array.from({ length: 5 }, (_, i) => {
    const b = props.run.battles[i];
    if (!b) return { label: tr('Awaiting report'), value: String(i + 1), symbol: '·' };
    const met = completion(b, goal.value);
    const value = attemptLabel(b, goal.value);
    const label = `${date.format(b.playedAt)} · ${clock.format(b.playedAt)} · ${b.mapName} · ${value} · ${tr(met === null ? 'Unscored' : met ? 'Met' : 'Missed')}`;
    return { b, value, label, symbol: met === null ? '?' : met ? '✓' : '×', met };
  }),
);
const selected = ref<{ current: BattleRecord; saved: BattleRecord } | null>(null);
let request = 0;
const failed = ref(false);
onDeactivated(() => {
  request++;
  selected.value = null;
});
async function open(b: BattleRecord) {
  const id = ++request;
  failed.value = false;
  try {
    // The score is a snapshot. A debrief always opens the latest corrected report.
    const [current] = await window.api.getEvidence(b.arenaId);
    if (id !== request) return;
    const match = current?.arenaId === b.arenaId && current.tankKey === b.tankKey;
    uiEvent('drill-view', !current ? 'empty' : match ? 'ok' : 'warn', { match });
    if (match) selected.value = { current, saved: b };
    else failed.value = true;
  } catch {
    if (id === request) failed.value = true;
  }
}
</script>
<template>
  <div class="progress" aria-live="polite">
    <b>{{ goal.name }}{{ goal.mode ? ' · ' + $t(goal.mode) : '' }} · {{ criterion(goal) }}</b>
    <div class="steps">
      <button
        v-for="({ b, value, label, symbol, met }, i) in slots"
        :key="i"
        :disabled="!b"
        :title="$t(label)"
        :aria-label="$t('Attempt ') + (i + 1) + '. ' + label"
        @click="b && open(b)"
        :class="met === true ? 'positive' : met === false ? 'negative' : 'dim'"
      >
        <span>{{ symbol }}</span
        ><strong>{{ value }}</strong>
      </button>
    </div>
    <p v-if="failed" class="negative">{{ $t('The current battle report is unavailable.') }}</p>
    <div v-if="run.finished && result" class="complete">
      <b :class="passed ? 'positive' : 'text-gold'"
        >{{ passed ? $t('Target met') : result.met + 5 - result.known >= 4 ? $t('Inconclusive') : $t('Below target') }} ·
        {{ result.met }}/5</b
      >
      <span v-if="result.known < 5"> · {{ 5 - result.known }} {{ $t('unscored') }}</span>
      <p v-if="!compact && prior?.known" class="note">
        {{ $t('Before ·') }} {{ prior.met }}/{{ prior.known }} {{ $t('met in') }} {{ prior.count }} {{ $t('reports') }}
      </p>
      <p v-if="!compact && prior?.previous" class="note">
        {{ $t('Previous set ·') }} {{ prior.previous.met }}{{ $t('/5 met') }}
        <span v-if="prior.previous.known < 5"> · {{ 5 - prior.previous.known }} {{ $t('unscored') }}</span>
      </p>
      <dl>
        <div v-for="metric in ['damage', 'assist'] as const" :key="metric">
          <dt>{{ $t('Avg.') }} {{ $t(metric) }}</dt>
          <dd>{{ number(result[metric]) }}</dd>
          <dd v-if="prior" :class="result[metric] < prior[metric] ? 'negative' : 'positive'">
            {{ signed(result[metric] - prior[metric]) }}
          </dd>
        </div>
      </dl>
      <p v-if="goal.kind === 'damage' || goal.kind === 'assist'" class="note">
        {{ $t('Average vs. target ·') }} {{ signed(result[goal.kind] - goal.target) }}
      </p>
      <p v-if="!compact" class="note">{{ $t(verdict(run)) }}</p>
      <p v-else-if="prior" class="note">{{ $t('Changes vs.') }} {{ prior.count }} {{ $t('reports at drill start') }}</p>
    </div>
    <template v-else>
      <b v-if="ceiling < 4">{{ $t('At most') }} {{ ceiling }}{{ $t('/5 with current reports') }}</b>
      <b v-else>{{ result?.met ?? 0 }} {{ $t('of 4 needed') }}</b> · {{ run.battles.length }}{{ $t('/5 reports') }}
      <span v-if="result && result.known < result.count"> · {{ result.count - result.known }} {{ $t('unscored') }}</span>
    </template>
    <BattleDebriefModal
      v-if="selected"
      :battle="selected.current"
      :saved-attempt="run.finished ? { battle: selected.saved, goal } : undefined"
      @close="selected = null"
    />
  </div>
</template>
<style scoped>
.progress {
  container-type: inline-size;
  overflow-wrap: anywhere;
}
.steps {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px;
  margin: 10px 0;
}
.steps button {
  min-height: 48px;
  background: var(--sub);
  border-bottom: 2px solid currentColor;
  font-weight: bold;
  display: grid;
  place-content: center;
  font-size: clamp(11px, 4.5cqw, 23px);
  line-height: 1.4;
}
.steps button:hover:enabled {
  background: var(--gold-bg);
}
.steps button:enabled {
  animation: fill 0.55s ease-out;
}
.steps button:disabled {
  border-bottom-style: dashed;
}
.complete {
  animation: fill 0.8s ease-out;
}
.complete > b {
  font: 800 clamp(21px, 8cqw, 36px)/1.2 var(--display);
}
dl {
  margin-block: 8px;
  font-size: 0.94em;
}
dl div {
  display: grid;
  grid-template-columns: 1fr 4em 4em;
  border-block-start: 1px solid var(--line);
  padding-block: 3px;
}
dd {
  font-weight: 700;
  text-align: right;
}
@keyframes fill {
  from {
    background: var(--gold-bg);
  }
}
@media (max-height: 640px) {
  .steps {
    margin: 6px 0;
  }
  .steps button {
    min-height: 44px;
  }
  dl {
    margin-block: 4px;
  }
  dl div {
    padding-block: 1px;
  }
}
</style>
