<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { MapPoint } from '../../shared/types/battle-map';
import { columns, rows } from '../../shared/utils/firing-position';

const props = withDefaults(defineProps<{
  background?: Uint8Array;
  label: string;
  scale?: number;
  origin?: MapPoint;
  clickable?: boolean;
}>(), { background: undefined, scale: 1, origin: () => ({ x: 0, y: 0 }) });
defineEmits<{ pick: [event: MouseEvent] }>();
const canvas = ref<HTMLCanvasElement>();
onMounted(() => {
  const rgba = props.background;
  if (rgba?.length === 512 * 512 * 4) {
    canvas.value?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba), 512), 0, 0);
  }
});
const x = (n: number) => (n * props.scale - props.origin.x) * 500;
const y = (n: number) => (n * props.scale - props.origin.y) * 500;
</script>

<template>
  <div class="field-map">
    <canvas ref="canvas" width="512" height="512" aria-hidden="true"
      :style="{ transform: 'translate(' + -100 * origin.x + '%, ' + -100 * origin.y + '%) scale(' + scale + ')' }" />
    <svg viewBox="0 0 500 500" role="img" :aria-label="label" :class="{ clickable }" @click="$emit('pick', $event)">
      <g v-for="i in 10" :key="i" class="grid-label">
        <path :d="'M' + x(i / 10) + ' 0v500 M0 ' + y(i / 10) + 'h500'" stroke="#fff" stroke-opacity=".27" />
        <text :x="x((i - .5) / 10)" y="18">{{ columns[i - 1] }}</text>
        <text x="12" :y="y((i - .5) / 10) + 5">{{ rows[i - 1] }}</text>
      </g>
      <slot />
    </svg>
  </div>
</template>

<style scoped>
.field-map { position: relative; aspect-ratio: 1; background: #203239; border-radius: 5px; overflow: hidden; }
canvas, .field-map svg { position: absolute; inset: 0; width: 100%; height: 100%; transform-origin: 0 0; }
canvas { opacity: .88; }
.clickable { cursor: crosshair; }
.grid-label { font-weight: 700; font-size: 15px; fill: #fff; text-anchor: middle; }
.grid-label text { paint-order: stroke; stroke: #112128; stroke-width: 3px; }
</style>
