<script setup lang="ts">
defineProps<{ bearing: number }>();
</script>

<template>
  <path class="gun-direction" :transform="'rotate(' + bearing + ')'" d="M-6 -12.5 0 -21.5 6 -12.5 0 -14Z"
    fill="currentColor" stroke="#101c23" stroke-width="1.8" stroke-linejoin="round" pointer-events="none" />
</template>
