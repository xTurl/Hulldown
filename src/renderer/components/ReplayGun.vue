<script setup lang="ts">
defineProps<{ bearing: number }>();
</script>

<template>
  <path class="gun-direction" :transform="'rotate(' + bearing + ')'" d="M-6 -14 0 -21.5 6 -14 0 -15.5Z"
    fill="currentColor" stroke="#101c23" stroke-width="1.8" stroke-linejoin="round" pointer-events="none" />
</template>
