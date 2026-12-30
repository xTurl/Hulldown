<script setup lang="ts">
import { ref } from 'vue';
import { setupIcons } from '../data/setup-icons';

defineProps<{ name: keyof typeof setupIcons; original?: string }>();
const failed = ref<string>();
</script>

<template>
  <img v-if="original && failed !== original" :src="original" alt="" @error="failed = original" />
  <svg v-else aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path :d="setupIcons[name]" />
  </svg>
</template>
