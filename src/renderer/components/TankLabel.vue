<script setup lang="ts">
import TankThumbnail from './TankThumbnail.vue';
import TankTier from './TankTier.vue';

defineProps<{ name: string; imageKey?: string; tankId?: number | null; tier?: number }>();
</script>

<template>
  <span class="tank-label">
    <template v-if="(imageKey || tankId) && imageKey !== 'frontline:multiple'">
      <TankThumbnail :image-key="imageKey" :tank-id="tankId" />
      <TankTier :image-key="imageKey" :tank-id="tankId" :tier="tier" />
    </template>
    <span>{{ name }}</span>
  </span>
</template>

<style scoped>
.tank-label { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; vertical-align: middle; overflow-wrap: anywhere; }
.tank-label .thumbnail { width: 44px; height: 28px; }
</style>
