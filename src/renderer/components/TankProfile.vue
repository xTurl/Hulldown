<script setup lang="ts">
// Generic side profiles distinguish the class filters even without the game icons.
defineProps<{ type: string }>();
</script>

<template>
  <svg aria-hidden="true" viewBox="0 0 160 66" fill="currentColor">
    <g v-if="!type" stroke="currentColor" fill="none" stroke-width="4">
      <path d="M56 19 96 4l40 15-40 15z" fill="currentColor" fill-opacity=".26" />
      <path d="m56 32 40 15 40-15M56 45l40 15 40-15" />
    </g>
    <template v-else>
      <g v-if="type === 'lightTank'">
        <path d="M34 22h45l6-8h14l2-4h10v4l10 5 2 9-10 5H83l-6-7H34zM28 21h9v6h-9z" />
        <path class="shade" d="m86 17 12-1-3 15H84l-4-7zm13 14 2-14 16 4 2 6-9 4z" />
      </g>
      <g v-else-if="type === 'mediumTank'">
        <path d="m14 17 58 2 9-6 15-2V7h16l2 5 17 6 5 9-17 6H78l-8-10-56-2zM8 16h10v6H8z" />
        <path class="shade" d="m82 15 14-1-5 16H80l-6-8zm12 15 5-16 29 6 4 6-15 4z" />
      </g>
      <g v-else-if="type === 'heavyTank'">
        <path d="M10 15h48v-3h9l8-5h15V3h18v4h21l7 6v16l-20 4H71l-6-9h-8v-3H10zm-7-2h14v10H3z" />
        <path class="shade" d="m77 10 14-1-6 21H73L68 16zm12 20 5-20h33l6 5v12l-18 3z" />
        <path d="M96 14h12v3H96zm20 0h12v3h-12z" />
      </g>
      <g v-else-if="type === 'AT-SPG'">
        <path d="m4 20 65-1 10-10h41l13 24H57l6-8H4zM1 19h8v8H1z" />
        <path class="shade" d="M81 12h9L80 30H63zm13 0h24l10 18H83z" />
        <path d="M98 17h17v3H98z" />
      </g>
      <g v-else>
        <path d="m27 6 2-6 44 17 10-6h10V7h17v4h28l4 22H72l-3-10z" />
        <path class="shade" d="m85 14 13 1-3 15H76l-3-8zm17 0h33l3 16H99z" />
      </g>
      <g :transform="type === 'lightTank' ? 'translate(27 0) scale(.8 1)' : undefined">
        <path d="m40 45 17-10h77l17 4 2 8-14 15H55z" />
        <path class="shade" d="M48 46h101l-12 13H57zM59 37h30l-5 6H49zm34 0h38l15 5H89z" />
        <g v-for="i in 7" :key="i" :transform="'translate(' + (44 + i * 13.3) + ' 52)'">
          <circle r="5.6" /><circle class="shade" r="3" />
        </g>
      </g>
    </template>
  </svg>
</template>

<style scoped>
.shade { fill: var(--card); }
</style>
