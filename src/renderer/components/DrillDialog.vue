<script setup lang="ts">
import { ref, shallowRef, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { criterion, type Goal } from '../utils/drill';
import { useGoal } from '../composables/useGoal';
import type { Reference } from '../../shared/types/drill';
import { date, number } from '../utils/format';
import PanelDialog from './PanelDialog.vue';

const props = defineProps<{ goal: Goal; offerMonitor?: boolean }>();
const router = useRouter();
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
    if (token === request) reference.value = result;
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
async function start(monitor = false) {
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
  if (monitor) void router.push('/monitor');
  else emit('started');
  emit('close');
}
</script>
<template>
  <PanelDialog title="Five-battle drill" :focus-action="!!run && !run.finished" @close="$emit('close')">
    <b class="text-gold">{{ goal.name }} · {{ criterion(goal) }}</b>
    <p class="my-3">{{ goal.instruction }}</p>
    <p v-if="goal.scenario" class="note mb-3">{{ goal.scenario }}</p>
    <p>
      Meet the target in 4 of your next 5 full Random Battle reports in this tank.
      {{ goal.mode ? goal.mode + ' only.' : 'All Random formats count.' }}
    </p>
    <div class="my-4 py-3 border-y border-line">
      <b class="metric-label"
        >Starting point · {{ reference?.basis === 'session' ? 'Last session' : 'Recent local battles' }}</b
      >
      <p class="note">Up to 30 matching full reports before you start.</p>
      <p v-if="failed">Comparison unavailable. <button class="action" @click="preview">Retry</button></p>
      <template v-else-if="reference">
        <p>
          {{ reference.count }} {{ reference.count === 1 ? 'battle' : 'battles' }} ·
          {{ date.formatRange(reference.first, reference.last) }}
        </p>
        <p>
          <b>{{ reference.known ? reference.met + '/' + reference.known + ' met' : 'No scored attempts' }}</b> ·
          {{ number(reference.damage) }} avg. damage · {{ number(reference.assist) }} avg. assist
        </p>
        <p v-if="reference.previous" class="note mt-1">
          Last set at this target · {{ date.format(reference.previous.finished) }} ·
          {{ reference.previous.met }}/5 met
          <span v-if="reference.previous.known < 5"> · {{ 5 - reference.previous.known }} unscored</span>
        </p>
      </template>
      <p v-else>{{ busy ? 'Reading reports…' : 'No earlier full reports for this tank.' }}</p>
    </div>
    <p class="note">
      Missing measurements stay unscored. Late reports can reorder the set until the fifth full report. Then the
      result is saved on this device.
    </p>
    <p v-if="run && !run.finished" class="text-gold mt-2">
      This ends your {{ run.goal.name }} drill. You won’t be able to resume it.
      <template v-if="run.battles.length">
        {{ run.battles.length }} {{ run.battles.length === 1 ? 'attempt' : 'attempts' }} won’t appear in drill
        history. Individual reports stay available.
      </template>
    </p>
    <p v-if="changed && !error" class="text-gold mt-2" role="status">
      Drill not started. Check the refreshed comparison and confirm again.
    </p>
    <p v-if="error" class="negative" role="alert">{{ error }}</p>
    <div class="tools mt-4">
      <button
        class="btn"
        :autofocus="!!run && !run.finished"
        :class="{ primary: run && !run.finished }"
        @click="$emit('close')"
      >
        {{ run && !run.finished ? 'Keep training' : 'Cancel' }}
      </button>
      <button
        class="btn"
        :class="{ primary: !offerMonitor && (!run || run.finished) }"
        :disabled="busy || failed"
        @click="start()"
      >
        {{ run && !run.finished ? 'Replace drill' : 'Start drill' }}
      </button>
      <button
        v-if="offerMonitor && (!run || run.finished)"
        class="btn primary"
        :disabled="busy || failed"
        @click="start(true)"
      >
        Start &amp; open Monitor
      </button>
    </div>
  </PanelDialog>
</template>
