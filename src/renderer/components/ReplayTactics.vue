<script setup lang="ts">
import { computed } from 'vue';
import type { MapPoint } from '../../shared/types/battle-map';
import { balanceState, type Flank, type ForceCount } from '../../shared/utils/replay-flanks';
import type { Maneuver } from '../../shared/utils/replay-support';

const props = defineProps<{
  scale: number;
  zones: (Flank & ForceCount)[];
  selected?: Flank['name'];
  player?: MapPoint;
  target?: Maneuver;
}>();
const tints = { ahead: '#62e99e', behind: '#ff695b', even: '#ffcb68', lost: '#ffcb68', uncertain: '#ffcb68',
  uncontested: 'none', unknown: 'none', incomplete: 'none' };
const arrow = computed(() => {
  const { player, target, scale } = props;
  if (!target || !player) return;
  const dx = (target.x - player.x) * 500, dy = (target.y - player.y) * 500;
  const length = Math.hypot(dx, dy);
  const cell = (v: number) => Math.min(9, Math.floor(v * 10)) * 50;
  return {
    x: cell(target.x), y: cell(target.y),
    transform: 'translate(' + player.x * 500 + ' ' + player.y * 500 + ') rotate(' + Math.atan2(dy, dx) * 180 / Math.PI + ')',
    tip: length - 13 / scale, head: (length * scale < 47 ? .6 : 1) / scale,
  };
});
</script>

<template>
  <g pointer-events="none">
    <g v-for="zone of zones" :key="zone.name" class="band" :transform="zone.axis === 'y' ? 'matrix(0 1 1 0 0 0)' : undefined">
      <rect :x="zone.start * 500" y="0" :width="(zone.end - zone.start) * 500" height="500"
        :fill="tints[balanceState(zone)]" :opacity="!selected ? .1 : selected === zone.name ? .2 : 0" />
      <path v-if="zone.start" :d="'M' + (zone.start * 500) + ' 0v500'" stroke="#fff" stroke-dasharray="6 6" stroke-width="2" opacity=".65" />
      <rect v-if="selected === zone.name" :x="zone.start * 500 + 2" y="2" :width="(zone.end - zone.start) * 500 - 4"
        height="496" stroke="#ffe0a2" stroke-width="3" fill="none" />
    </g>
    <g v-if="arrow && target" class="maneuver" stroke-linecap="round" stroke-linejoin="round">
      <rect :x="arrow.x + 1" :y="arrow.y + 1" width="48" height="48" fill="#ffca42" fill-opacity=".29" stroke="#503107" stroke-width="5" />
      <rect :x="arrow.x + 1" :y="arrow.y + 1" width="48" height="48" fill="none" stroke="#ffe17c" stroke-width="2.5" />
      <g :transform="arrow.transform" fill="none">
        <g v-for="(colour, i) of ['#382609', '#ffdf64']" :key="colour" :stroke="colour" :stroke-width="i ? 4 : 8">
          <path :d="'M' + 10 / scale + ' 0H' + arrow.tip" stroke-dasharray="6 7" />
          <path :transform="'translate(' + arrow.tip + ' 0) scale(' + arrow.head + ')'" d="M-11 -8L0 0 -11 8" />
        </g>
      </g>
    </g>
  </g>
</template>
