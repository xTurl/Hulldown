<script setup lang="ts">
import { computed, ref } from 'vue';
import type { BattleRecord } from '../../shared/types';
import { identifies, useNotebook } from '../stores/notebook';
import { mapLabel } from '../i18n';
import PanelDialog from './PanelDialog.vue';

const props = defineProps<{ battle: BattleRecord; location?: string; hiddenTrigger?: boolean }>();
const emit = defineEmits<{ editing: [] }>();
const position = ref<string>();
const book = useNotebook();
const entry = computed(() => book.entries.find(e => identifies(props.battle, e)));
const editing = ref(false), favorite = ref(false), note = ref(''), flags = ref<string[]>([]), error = ref(false);
function edit(feedback?: string) {
  emit('editing');
  position.value = props.location;
  favorite.value = entry.value?.favorite ?? false;
  note.value = entry.value?.note ?? '';
  flags.value = [...(entry.value?.flags ?? [])];
  if (feedback && !flags.value.includes(feedback)) flags.value.push(feedback);
  editing.value = true;
  error.value = false;
}
function save() {
  error.value = !book.save(props.battle, favorite.value, note.value, flags.value);
  if (!error.value) editing.value = false;
}
defineExpose({ edit });
</script>
<template>
  <button v-if="!hiddenTrigger" class="action" @click="edit()">{{ entry?.favorite ? '★' : '☆' }} {{ $t(entry ? 'Edit notes' : 'Notes') }}</button>
  <PanelDialog v-if="editing" :title="$t('Battle notebook') + ' · ' + battle.tankName" @close="editing = false">
    <p class="note mb-3">{{ $t('Saved with the example battle') }} · {{ mapLabel(battle.mapName) }}</p>
    <label class="tools"><input type="checkbox" v-model="favorite" /> {{ $t('Favourite battle') }}</label>
    <label class="block mt-4">{{ $t('Private notes') }}
      <textarea class="field block w-full mt-2" rows="5" maxlength="4000" v-model="note" />
    </label>
    <button v-if="position" class="action" :disabled="note.length + position.length + 2 > 4000"
      @click="note += (note ? '\n' : '') + position + ' '">{{ $t('Insert position') }} · {{ position }}</button>
    <h4 v-if="flags.length" class="eyebrow mt-4">{{ $t('Questionable advice') }}</h4>
    <div v-for="(flag, i) in flags" :key="i" class="mt-2">
      <p class="whitespace-pre-wrap">{{ flag }}</p>
      <button class="action" @click="flags.splice(i, 1)">{{ $t('Remove flag') }}</button>
    </div>
    <p class="note mt-3">{{ $t('Saved only in this profile. Notes and flags are not sent to anyone or used for scoring.') }}</p>
    <p v-if="error" class="negative" role="alert">{{ $t('Could not save your notes. Check local storage.') }}</p>
    <template #actions>
      <button class="btn" @click="editing = false">{{ $t('Cancel') }}</button>
      <button class="btn primary" @click="save">{{ $t('Save') }}</button>
    </template>
  </PanelDialog>
</template>
