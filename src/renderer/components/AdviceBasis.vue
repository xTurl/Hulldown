<script setup lang="ts">
import { inject, ref } from 'vue';
import type { BattleRecord } from '../../shared/types';
import BattleNotes from './BattleNotes.vue';
import { adviceEditor } from '../stores/notebook';
const flag = inject(adviceEditor, null);
const props = defineProps<{ fact?: string; observation?: string; hypothesis?: string; replay?: boolean; battle?: BattleRecord }>();
const editor = ref<InstanceType<typeof BattleNotes>>();
function flagAdvice() {
  const text = [props.fact, props.observation, props.hypothesis].filter(Boolean).join('\n');
  if (flag) flag(text);
  else editor.value?.edit(text);
}
</script>

<template>
  <details class="basis">
    <summary>
      <span :class="{ 'text-gold': !hypothesis && observation, positive: !hypothesis && !observation }">{{ $t(hypothesis ? 'Hypothesis' : observation ? 'Observation' : 'Fact') }}</span>
      <strong>{{ $t('Why this advice?') }}</strong>
    </summary>
    <p v-if="fact"><b class="positive">{{ $t('Fact') }} · {{ $t(replay ? 'Replay evidence' : 'Full report') }}</b> · {{ fact }}</p>
    <p v-if="observation"><b class="text-gold">{{ $t('Observation') }}</b> · {{ observation }}</p>
    <p v-if="hypothesis"><b>{{ $t('Hypothesis') }}</b> · {{ hypothesis }}</p>
    <p v-if="hypothesis" class="dim">{{ $t('This is an option to try. The recording cannot prove what a different decision would have changed.') }}</p>
    <BattleNotes v-if="!flag && battle" ref="editor" :battle="battle" hidden-trigger />
    <button v-if="flag || battle" class="action" @click="flagAdvice">{{ $t('Flag questionable advice') }}</button>
  </details>
</template>

<style scoped>
.basis { font-size: .84rem; line-height: 1.45; color: var(--fg); overflow-wrap: anywhere; }
summary { cursor: pointer; padding: 6px 0; color: var(--dim); }
summary span { margin-right: .55rem; font-weight: 600; }
summary strong { text-decoration: underline; text-underline-offset: 3px; color: var(--fg); }
.basis[open] { background: var(--sub); padding: 4px 10px 10px; border-radius: 6px; }
.basis p { margin: .35rem 0 0; }
</style>
