<script setup lang="ts">
import { computed, ref } from 'vue';
import { useTankPresentation } from '../stores/tankPresentation';
import { useVisibleThumbnail } from '../composables/useTankThumbnails';
import TankProfile from './TankProfile.vue';
import Icon from './Icon.vue';

const props = defineProps<{ imageKey?: string; tankId?: number | null; type?: string; contour?: string }>();
const models = useTankPresentation();
const vehicle = computed(() => models.vehicle(props.imageKey, props.tankId));
const vehicleType = computed(() => props.type || vehicle.value?.type);
const key = computed(() => props.imageKey || vehicle.value?.key);
const model = ref<HTMLElement>();
const images = useVisibleThumbnail(model, () => key.value);
</script>

<template>
  <span ref="model" class="thumbnail" aria-hidden="true">
    <img v-if="key && images[key]" :src="images[key]" alt="" @error="delete images[key]" />
    <img v-else-if="contour" class="contour" :src="contour" alt="" />
    <TankProfile v-else-if="vehicleType" :type="vehicleType" />
    <Icon v-else name="tanks" />
  </span>
</template>

<style scoped>
.thumbnail {
  flex: none;
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  place-items: center;
  width: 56px;
  height: 35px;
  color: var(--bar);
  pointer-events: none;
}
img { width: 100%; height: 100%; min-height: 0; object-fit: contain; filter: drop-shadow(0 2px 2px #0005); }
svg { width: 75%; height: 70%; }
.contour { height: 24px; background: #d7ddda; border-radius: 3px; }
</style>
