<script setup lang="ts">
import TankLabel from './TankLabel.vue';
import { onDeactivated, ref, watch } from 'vue';
import type { DrillRun } from '../../shared/types/drill';
import { useGoal } from '../composables/useGoal';
import PanelDialog from './PanelDialog.vue';

const props = defineProps<{ run: DrillRun }>();
const { save } = useGoal();
const open = ref(false);
const busy = ref(false);
function cancel() {
  open.value = false;
}
onDeactivated(cancel);
watch([() => props.run.id, () => props.run.battles.length], cancel);

async function end() {
  busy.value = true;
  await save({ type: 'clear', confirmed: { id: props.run.id, attempts: props.run.battles.length } });
  busy.value = false;
  cancel();
}
</script>
<template>
  <button class="action" :disabled="busy" @click="run.finished || !run.battles.length ? end() : (open = true)">
    {{ run.finished ? $t('Dismiss') : $t('End drill') }}
  </button>
  <PanelDialog v-if="open" data-drill :title="$t('End this drill?')" focus-action @close="cancel">
    <strong><TankLabel :image-key="run.goal.key" :name="run.goal.name" /> · {{ $t(run.goal.title) }}</strong>
    <p class="my-4">
      {{ $t('You won’t be able to resume this set. Your') }} {{ run.battles.length }}
      {{ $noun(run.battles.length, 'attempt') }} {{ $t('won’t appear in drill history. You can still open each battle report.') }}
    </p>
    <div class="tools">
      <button class="btn primary" autofocus @click="cancel">{{ $t('Keep training') }}</button>
      <button class="btn" :disabled="busy" @click="end">{{ $t('End drill') }}</button>
    </div>
  </PanelDialog>
</template>
