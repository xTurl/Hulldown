<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { tr } from '../i18n';
import { useTankPresentation } from '../stores/tankPresentation';

const props = defineProps<{ rank?: number | null; size?: number; best?: boolean }>();
const models = useTankPresentation();
const title = computed(() => ['', '3rd Class Mastery Badge', '2nd Class Mastery Badge', '1st Class Mastery Badge', 'Ace Tanker'][props.rank ?? 0]);
const label = computed(() => title.value && (props.best ? tr('Best mastery') + ' · ' : '') + tr(title.value));
const image = computed(() => models.data?.mastery[props.rank ?? 0]);
const failed = ref(false);
watch(image, () => { failed.value = false; });
</script>

<template>
  <span v-if="label" class="mastery-badge" role="img" :title="label" :aria-label="label"
    :style="{ '--size': (size ?? 24) + 'px' }">
    <img v-if="image && !failed" :src="image" alt="" @error="failed = true" />
    <span v-else class="medal" :class="{ ace: rank === 4 }">{{ ['', 'III', 'II', 'I', 'M'][rank ?? 0] }}</span>
  </span>
</template>

<style scoped>
.mastery-badge {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: var(--size);
  height: var(--size);
  vertical-align: middle;
}
.mastery-badge img { width: 100%; height: 100%; object-fit: contain; }
.medal {
  display: grid;
  place-items: center;
  width: 88%;
  height: 88%;
  border-radius: 50%;
  border: 1px solid #adb9c6;
  color: #e7eef6;
  background: #39434e;
  font: 800 calc(var(--size) * .54)/1 var(--display);
}
.medal.ace { color: #ffda7c; border-color: #e4a948; background: #61431e; }
</style>
