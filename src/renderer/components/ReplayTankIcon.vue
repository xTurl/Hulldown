<script setup lang="ts">
defineProps<{ type?: string }>();
</script>

<template>
  <svg viewBox="-14 -14 28 28" aria-hidden="true" fill="currentColor" stroke="var(--outline, var(--card))"
    stroke-width="1.8" stroke-linejoin="round">
    <path v-if="type === 'lightTank'" d="M0 -10 10 0 0 10 -10 0Z" />
    <g v-else-if="type === 'mediumTank' || type === 'heavyTank'">
      <path d="M0 -13 13 0 0 13 -13 0Z" />
      <path v-if="type === 'mediumTank'" d="M-6.5 6.5 6.5 -6.5" stroke-width="2.8" />
      <path v-else d="M-9 4 4 -9M-4 9 9 -4" stroke-width="2.7" />
    </g>
    <path v-else-if="type === 'AT-SPG'" d="M-12 -9H12L0 12Z" />
    <path v-else-if="type === 'SPG'" d="M-9 -9H9V9H-9Z" />
    <g v-else>
      <rect x="-7" y="-10" width="14" height="20" rx="3" />
      <path d="M-6 -7V7M6 -7V7M0 0V-14" stroke-width="2" />
      <circle r="3" />
    </g>
  </svg>
</template>
