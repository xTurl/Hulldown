<script setup lang="ts">
const paths = {
  damage: 'M3 3l5 2 3 4-2 2-4-3zM21 3l-5 2-3 4 2 2 4-3zM3 21l5-2 3-4-2-2-4 3zM21 21l-5-2-3-4 2-2 4 3z',
  assist: 'M9 8l3-3a5 5 0 0 1 7 7l-3 3m-1 1-3 3a5 5 0 0 1-7-7l3-3m0 7 8-8',
  xp: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  marks: 'M4 19 10 5m-4 14 6-14m0 14 6-14m-4 14 6-14',
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16.5 7.5l-3 6-6 3 3-6z',
  calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 3v4m10-4v4M3 10h18',
  session: 'M3 20h18M5 16v-6m7 6V3m7 13V7',
  tanks: 'M2 14h18l2 3-3 3H5l-3-3zM5 14l3-6h7l3 6m-2-4 6-4M7 17h.1m5 0h.1m5 0h.1',
  coach: 'M12 1v5m0 12v5M1 12h5m12 0h5M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  monitor: 'M2 4h20v13H2zM12 17v4M8 21h8',
  next: 'M4 12h16m-6-6 6 6-6 6',
  play: 'M6 4l13 8-13 8z',
  pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  map: 'M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15',
  chev: 'M9 5l7 7-7 7',
  close: 'M5 5l14 14m0-14L5 19',
  ok: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  alert: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8v5m0 3h.1',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8h.1M12 11v5',
  pin: 'M14 3l7 7-4 1-4 5-1 4-8-8 4-1 5-4zM8 16l-6 6',
  coins: 'M3 6a7 3 0 1 0 14 0 7 3 0 1 0-14 0M3 6v9c0 1.5 2 2.6 5 3M3 11c0 1.5 2 2.6 5 3M17 6v3m5 7a6 6 0 1 1-12 0 6 6 0 1 1 12 0M16 14v4',
  trends: 'M2 18l7-7 4 4 9-10M15 5h7v7',
  scan: 'M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3M4 13a8 8 0 0 0 15 3',
  down: 'M6 9l6 6 6-6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 6 0 0 1 16 0',
};
defineProps<{ name: keyof typeof paths }>();
</script>
<template>
  <svg
    aria-hidden="true"
    :data-forward="name === 'next' || name === 'chev' ? '' : undefined"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path :d="paths[name]" />
  </svg>
</template>

<style scoped>
svg {
  display: inline-block;
  vertical-align: middle;
  flex-shrink: 0;
}
</style>
