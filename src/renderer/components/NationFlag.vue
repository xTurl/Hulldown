<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { tr } from '../i18n';
import { nationName, nations } from '../utils/tankMetrics';
import { useTankPresentation } from '../stores/tankPresentation';

const props = defineProps<{ nation?: string; imageKey?: string; label?: boolean; backdrop?: boolean }>();
const models = useTankPresentation();
const code = computed(() => props.nation || props.imageKey?.split(/[:-]/, 1)[0] || '');
const name = computed(() => tr(nationName(code.value)));
const flag = computed(() => models.data?.flags[code.value]);
const failed = ref(false);
watch(flag, () => { failed.value = false; });
</script>
<template>
  <span v-if="code && (label || nations[code])" class="nation" :class="{ backdrop }" :title="name">
    <img v-if="flag && !failed" :src="flag" :alt="label ? '' : name" draggable="false" @error="failed = true" />
    <span v-else-if="backdrop" class="sr-only">{{ name }}</span>
    <span v-else-if="!label" :aria-label="name">{{ nations[code] }}</span>
    <template v-if="label">{{ name }}</template>
  </span>
</template>
<style scoped>
.nation { display: inline-flex; gap: 8px; align-items: center; flex: none; vertical-align: middle; }
.nation img { width: 27px; height: 18px; object-fit: cover; border-radius: 2px; box-shadow: 0 0 0 1px var(--line); }
.backdrop img { width: 100%; height: 100%; object-position: center 22%; border-radius: 0; box-shadow: none; }
.nation span { font-size: .75rem; color: var(--muted); }
</style>
