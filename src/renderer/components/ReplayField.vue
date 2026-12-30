<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { MapPoint } from '../../shared/types/battle-map';
import { columns, rows } from '../../shared/utils/firing-position';
import { mapView, zoomAt, type MapView } from '../composables/useReplayCamera';

const props = withDefaults(defineProps<{
  background?: Uint8Array;
  zoomBackground?: Uint8Array;
  label: string;
  scale: number;
  origin: MapPoint;
  maxScale?: number;
  clickable?: boolean;
}>(), { background: undefined, zoomBackground: undefined, maxScale: undefined });
const emit = defineEmits<{ pick: [event: MouseEvent]; navigate: [view: MapView] }>();
const canvas = ref<HTMLCanvasElement>();
const detail = ref<HTMLCanvasElement>();
function draw(layer?: HTMLCanvasElement, rgba?: Uint8Array) {
  if (!layer || !rgba || !(rgba.buffer instanceof ArrayBuffer)) return;
  const size = Math.sqrt(rgba.length / 4);
  if (![512, 1024, 1536, 2048].includes(size)) return;
  layer.width = layer.height = size;
  const pixels = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length);
  layer.getContext('2d')?.putImageData(new ImageData(pixels, size), 0, 0);
}
onMounted(() => {
  draw(canvas.value, props.background);
  draw(detail.value, props.zoomBackground);
});
const x = (n: number) => (n * props.scale - props.origin.x) * 500;
const y = (n: number) => (n * props.scale - props.origin.y) * 500;
// Panning can leave a sector partly visible. Centre its label in the visible part.
function labelAt(edge: number) {
  const start = Math.max(0, edge - 50 * props.scale), end = Math.min(500, edge);
  return end - start >= 44 ? (start + end) / 2 : -50;
}

const dragging = ref(false);
let press: { id: number; x: number; y: number; origin: MapPoint } | undefined;
let dragged = false;
function wheel(event: WheelEvent) {
  if (press || !event.deltaY) return;
  const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.height : 1;
  const cursor = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
  const next = zoomAt(props, cursor, event.deltaY * unit, props.maxScale);
  if (next.scale !== props.scale) emit('navigate', next);
}
function start(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return;
  dragged = false;
  press = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: props.origin };
}
function move(event: PointerEvent) {
  if (!press || event.pointerId !== press.id) return;
  if (!(event.buttons & 1)) return finish(event);
  const dx = event.clientX - press.x, dy = event.clientY - press.y;
  const svg = event.currentTarget as SVGSVGElement;
  if (!dragging.value) {
    // Let clicks reach tanks and firing points until the pointer really moves.
    if (Math.hypot(dx, dy) < 4) return;
    dragged = true;
    if (props.scale === 1) return;
    svg.setPointerCapture(event.pointerId);
    dragging.value = true;
  }
  const box = svg.getBoundingClientRect();
  emit('navigate', mapView(props.scale, press.origin.x - dx / box.width, press.origin.y - dy / box.height));
}
function finish(event: PointerEvent) {
  if (press?.id !== event.pointerId) return;
  press = undefined;
  dragging.value = false;
}
function guardClick(event: MouseEvent) {
  if (dragged && event.detail) event.stopImmediatePropagation();
}
</script>

<template>
  <div class="field-map">
    <div class="background" aria-hidden="true"
      :style="{ transform: 'translate(' + -100 * origin.x + '%, ' + -100 * origin.y + '%) scale(' + scale + ')' }">
      <canvas ref="canvas" />
      <canvas v-if="zoomBackground" ref="detail" :style="{ opacity: Math.min(1, scale - 1) }" />
    </div>
    <svg viewBox="0 0 500 500" role="img" :aria-label="label" :class="{ clickable, pannable: scale > 1, dragging }"
      @wheel.prevent="wheel" @pointerdown="start" @pointermove="move" @pointerup="finish"
      @pointercancel="finish" @lostpointercapture.self="finish" @pointerleave="!dragging && finish($event)"
      @click.capture="guardClick" @click="emit('pick', $event)">
      <g v-for="i in 10" :key="i" class="grid-label">
        <path :d="'M' + x(i / 10) + ' 0v500 M0 ' + y(i / 10) + 'h500'" stroke="#fff" stroke-opacity=".27" />
        <text :x="labelAt(x(i / 10))" y="18">{{ columns[i - 1] }}</text>
        <text x="12" :y="labelAt(y(i / 10)) + 5">{{ rows[i - 1] }}</text>
      </g>
      <slot />
    </svg>
  </div>
</template>

<style scoped>
.field-map { position: relative; aspect-ratio: 1; background: #203239; border-radius: 5px; overflow: hidden; user-select: none; }
.background, canvas, .field-map svg { position: absolute; inset: 0; width: 100%; height: 100%; transform-origin: 0 0; }
.background { opacity: .88; }
.clickable { cursor: crosshair; }
.pannable { cursor: grab; touch-action: none; }
.dragging, .dragging :deep(*) { cursor: grabbing; }
.grid-label { font-weight: 700; font-size: 15px; fill: #fff; text-anchor: middle; }
.grid-label text { paint-order: stroke; stroke: #112128; stroke-width: 3px; }
</style>
