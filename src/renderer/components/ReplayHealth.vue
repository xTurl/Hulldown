<script setup lang="ts">
defineProps<{ hp: { current: number; max: number } }>();
</script>

<template>
  <g class="hp-ring" pointer-events="none" aria-hidden="true">
    <circle r="16" fill="#071016eb" />
    <circle r="13" fill="none" stroke="#29363d" stroke-width="3.6" />
    <circle v-if="hp.current" r="13" fill="none" stroke="currentColor" stroke-width="3.6"
      pathLength="100" :stroke-dasharray="hp.current * 100 / hp.max + ' 100'" transform="scale(-1 1) rotate(-90)"
      :stroke-linecap="hp.current / hp.max < .04 ? 'round' : 'butt'" />
  </g>
</template>
