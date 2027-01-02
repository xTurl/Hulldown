<script setup lang="ts">
import AdviceBasis from './AdviceBasis.vue';
import type { CoachLesson } from '../../shared/types';

defineProps<{ lesson: CoachLesson; fact?: string; observation?: string }>();
</script>

<template>
  <div class="lesson">
    <p v-if="lesson.focus"><b>{{ $t('What to watch') }}</b>{{ lesson.focus }}</p>
    <slot />
    <AdviceBasis :fact="fact" :observation="lesson.focus || lesson.strength || observation"
      :hypothesis="lesson.next" />
    <p class="next"><b>{{ $t('Next battle') }}</b>{{ lesson.next }}</p>
    <p v-if="lesson.strength"><b class="positive">{{ $t('What went well') }}</b>{{ lesson.strength }}</p>
  </div>
</template>

<style scoped>
.lesson { display: grid; gap: .7rem; margin-block: .85rem; line-height: 1.4; overflow-wrap: anywhere; }
b { display: block; font-size: .8125rem; margin-bottom: .12rem; }
.next { padding: .6rem .8rem; border-left: 3px solid var(--gold); background: var(--sub); font-weight: 600; }
.next b { color: var(--gold); }
</style>
