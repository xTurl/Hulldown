<script setup lang="ts">
import { computed } from 'vue';
import { romanTier } from '../../shared/utils/vehicles';
import { useTankPresentation } from '../stores/tankPresentation';

const props = defineProps<{ tier?: number; imageKey?: string; tankId?: number | null }>();
const models = useTankPresentation();
const label = computed(() => romanTier(props.tier || models.tier(props.imageKey, props.tankId)));
</script>
<template>
  <span v-if="label !== '—'" class="tank-tier" :aria-label="$t('Tier') + ' ' + label">{{ label }}</span>
</template>
<style scoped>
.tank-tier { flex: none; font: 800 16px/1 var(--display); color: var(--gold); }
</style>
