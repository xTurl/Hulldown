<script setup lang="ts">
import TankLabel from './TankLabel.vue';
import { ref, shallowRef, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { criterion, type Goal } from '../utils/drill';
import { useGoal } from '../composables/useGoal';
import type { Reference } from '../../shared/types/drill';
import { date, number } from '../utils/format';
import { useToastStore } from '../stores/toast';
import { uiEvent } from '../diagnostics';
import PanelDialog from './PanelDialog.vue';

const props = defineProps<{ goal: Goal; offerMonitor?: boolean; showHistory?: boolean }>();
const router = useRouter();
const toast = useToastStore();
const openMonitor = ref(false);
const emit = defineEmits<{ close: []; started: [] }>();
const { save, run, error } = useGoal();
const reference = shallowRef<Reference | null>(null);
const busy = ref(true);
const failed = ref(false);
const changed = ref(false);
const saving = ref(false);
let request = 0;
async function preview() {
  const token = ++request;
  busy.value = true;
  failed.value = false;
  try {
    const result = await window.api.previewDrill({ ...props.goal });
    if (token === request) {
      reference.value = result;
      uiEvent('drill-view', result ? 'ok' : 'empty', { count: result?.count ?? 0, full: true });
    }
  } catch {
    if (token === request) failed.value = true;
  } finally {
    if (token === request) busy.value = false;
  }
}
onMounted(preview);
// A scan may change which set the user is about to replace.
watch([() => run.value?.id, () => run.value?.battles.length], () => {
  if (!saving.value) {
    changed.value = true;
    void preview();
  }
});
async function start() {
  saving.value = true;
  busy.value = true;
  const current = run.value;
  const confirmed =
    current && !current.finished ? { id: current.id, attempts: current.battles.length } : undefined;
  const saved = await save({ type: 'start', goal: { ...props.goal }, reference: reference.value, confirmed });
  if (!saved) {
    changed.value = true;
    saving.value = false;
    await preview();
    return;
  }
  toast.show('Drill started. Progress updates after each matching report.', 'success');
  if (props.offerMonitor && openMonitor.value) void router.push('/monitor');
  else emit('started');
  emit('close');
}
</script>
<template>
  <PanelDialog data-drill :title="$t('Five-battle drill')" :focus-action="!!run && !run.finished" @close="$emit('close')">
    <b class="text-gold"><TankLabel :image-key="goal.key" :name="goal.name" /> · {{ criterion(goal) }}</b>
    <p class="my-3">{{ $t(goal.instruction) }}</p>
    <p v-if="goal.scenario" class="note mb-3">{{ $t(goal.scenario) }}</p>
    <p>
      {{ $t('Meet the target in 4 of your next 5 full Random Battle reports in this tank.') }}
      {{ goal.mode ? $t('{0} only.', $t(goal.mode)) : $t('All Random formats count.') }}
    </p>
    <div class="my-4 py-3 border-y border-line">
      <b class="metric-label"
        >{{ $t('Starting point ·') }} {{ reference?.basis === 'session' ? $t('Last session') : $t('Recent local battles') }}</b
      >
      <p class="note">{{ $t('Up to 30 matching full reports before you start.') }}</p>
      <p v-if="reference && !goal.scenario && goal.kind !== 'opening'" class="note">
        {{ $t('This sample tracks your progress. It does not change the proposed target.') }}
      </p>
      <p v-if="failed">{{ $t('Comparison unavailable.') }} <button class="action" @click="preview">{{ $t('Retry') }}</button></p>
      <template v-else-if="reference">
        <p>
          {{ reference.count }} {{ $noun(reference.count, 'battle') }} ·
          {{ date.formatRange(reference.first, reference.last) }}
        </p>
        <p>
          <b>{{ reference.known ? reference.met + '/' + reference.known + $t(' met') : $t('No scored attempts') }}</b> ·
          {{ number(reference.damage) }} {{ $t('avg. damage ·') }} {{ number(reference.assist) }} {{ $t('avg. assist') }}
        </p>
        <p v-if="reference.previous" class="note mt-1">
          {{ $t('Last set at this target ·') }} {{ date.format(reference.previous.finished) }} ·
          {{ reference.previous.met }}{{ $t('/5 met') }}
          <span v-if="reference.previous.known < 5"> · {{ 5 - reference.previous.known }} {{ $t('unscored') }}</span>
        </p>
      </template>
      <p v-else>{{ busy ? $t('Reading reports…') : $t('No earlier full reports for this tank.') }}</p>
    </div>
    <p class="note">
      {{ $t('Missing measurements stay unscored. Late reports can reorder the set until the fifth full report. Then the result is saved on this device.') }}
    </p>
    <p v-if="showHistory" class="mt-4">
      {{ $t('Drill history opens after you start. You can also follow progress beside the battle log or in Monitor.') }}
    </p>
    <div v-if="offerMonitor" class="mt-4 border-t border-line pt-3">
      <p>{{ $t('Drill progress replaces the suggestion beside your battle log. You can end the drill there.') }}</p>
      <label class="flex items-center gap-2 mt-3 cursor-pointer">
        <input v-model="openMonitor" type="checkbox" class="accent-gold" />
        <b>{{ $t('Open Monitor after starting') }}</b>
      </label>
      <p class="note mt-1">{{ $t('Monitor shows your latest battle and progress in a compact view. Leaving it keeps the drill active.') }}</p>
    </div>
    <template #actions>
      <p v-if="run && !run.finished" class="text-gold mb-3">
        {{ $t('This ends your') }} {{ run.goal.name }} {{ $t('drill. You won’t be able to resume it.') }}
        <template v-if="run.battles.length">
          {{ run.battles.length }} {{ $noun(run.battles.length, 'attempt') }} {{ $t('won’t appear in drill history. Individual reports stay available.') }}
        </template>
      </p>
      <p v-if="changed && !error" class="text-gold mb-3" role="status">
        {{ $t('Drill not started. Check the refreshed comparison and confirm again.') }}
      </p>
      <p v-if="error" class="negative mb-3" role="alert">{{ $t(error) }}</p>
      <div class="tools">
        <button
          class="btn"
          :autofocus="!!run && !run.finished"
          :class="{ primary: run && !run.finished }"
          @click="$emit('close')"
        >
          {{ run && !run.finished ? $t('Keep training') : $t('Cancel') }}
        </button>
        <button
          class="btn"
          :class="{ primary: !run || run.finished }"
          :disabled="busy || failed"
          @click="start()"
        >
          {{ run && !run.finished ? $t('Replace drill') : $t('Start drill') }}
        </button>
      </div>
    </template>
  </PanelDialog>
</template>
