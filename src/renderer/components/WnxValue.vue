<script setup lang="ts">
import { getWnxColor } from '../../shared/utils/wnx';
import { ratingHint, wnxDescription } from '../utils/format';

defineProps<{
  value?: number | null;
  fallback?: boolean | number;
  estimated?: boolean;
}>();
</script>

<template>
  <span v-if="value != null" class="wnx-value" :style="{ backgroundColor: getWnxColor(value) }"
    :title="ratingHint('WNX', estimated, fallback) ?? $t(wnxDescription)"
  >{{ value }}{{ fallback ? '*' : '' }}</span>
  <span v-else class="dim" :title="$t('WNX requires a battle result and matching tank values.')">—</span>
</template>

<style scoped>
.wnx-value {
  display: inline-block;
  color: #fff;
  border-radius: 3px;
  padding: .08em .35em;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
  white-space: nowrap;
}
</style>
