<script setup lang="ts">
import { signed } from '../utils/format';
defineProps<{ value?: number | null }>();
</script>
<template>
  <span v-if="value != null" class="delta" :class="value > 0 ? 'positive' : value < 0 ? 'negative' : 'dim'">
    <span class="sr-only">{{ $t('Change after latest battle') }} </span>{{ signed(value) }}
  </span>
</template>
<style scoped>
.delta {
  font:
    700 var(--delta-size)/1.3 Open,
    sans-serif;
  letter-spacing: 0;
}
</style>
