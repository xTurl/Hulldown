<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { uiEvent } from '../diagnostics';
import type { BattleMap, MapPoint } from '../../shared/types/battle-map';
import { columns, rows, sectorOf, focusShot, incomingContext, positionContext, shotBeforeHit } from '../../shared/utils/firing-position';
import { duration, fixed, number } from '../utils/format';
import { tr } from '../i18n';
import Icon from './Icon.vue';

const props = defineProps<{ map: BattleMap; visible: boolean; preferIncoming?: boolean }>();
const { route, shots, incoming } = props.map;
const canvas = ref<HTMLCanvasElement>();
onMounted(() => {
  const rgba = props.map.background;
  if (rgba?.length === 512 * 512 * 4) {
    canvas.value?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba), 512), 0, 0);
  }
});
const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
const selected = ref(focusShot(shots));
const receiving = ref(!!incoming.length && (props.preferIncoming || !shots.length));
const received = ref(Math.max(0, incoming.findIndex(h => h.from)));
const active = computed({
  get: () => receiving.value ? received.value : selected.value,
  set: (index: number) => { if (receiving.value) received.value = index; else selected.value = index; },
});
const points = computed(() => receiving.value ? incoming : shots);
watch([receiving, () => props.visible], ([inbound, visible]) => {
  if (!visible) return;
  const count = points.value.length;
  uiEvent(inbound ? 'hits-view' : 'shots-view', count ? 'ok' : 'empty', { count });
}, { immediate: true });
const current = computed(() => points.value[active.value]);
const hit = computed(() => receiving.value ? incoming[received.value] : undefined);
const source = computed(() => incomingContext(props.map, received.value));
const afterShot = computed(() => {
  const indices = incoming.flatMap((h, i) => shotBeforeHit(shots, h) === selected.value ? [i] : []);
  return indices.find(i => incoming[i].from) ?? indices[0];
});
const incomingAfterShot = computed(() => afterShot.value == null ? undefined : incomingContext(props.map, afterShot.value));
const beforeHit = computed(() => hit.value && shotBeforeHit(shots, hit.value));
const comparedShot = computed(() => beforeHit.value != null && source.value?.angle != null &&
  Math.abs(source.value.angle) >= 45 ? shots[beforeHit.value] : undefined);
const shotTime = (time: number) => time < 1 ? '0:00' : duration(Math.floor(time));
const shot = computed(() => receiving.value ? undefined : shots[selected.value]);
const shotArrow = computed(() => shot.value ?? comparedShot.value);
const stepLabel = computed(() => hit.value ? tr('Hit {0} of {1}', active.value + 1, points.value.length)
  : tr('Shot {0} of {1}', active.value + 1, points.value.length));
const sector = computed(() => sectorOf(current.value));
const context = computed(() => positionContext(props.map, selected.value));
const pair = ref<{ first: number; second: number }>();
const back = computed(() => pair.value?.second === selected.value ? pair.value.first : undefined);
const alternate = computed(() => context.value.comparison?.index ?? back.value);
function compare() {
  const index = alternate.value;
  if (index == null) return;
  pair.value = { first: selected.value, second: index };
  selected.value = index;
  zoom.value = true;
}
const zoom = ref(false);
function switchView(inbound: boolean, index?: number) {
  if (inbound === receiving.value && index == null) return;
  receiving.value = inbound;
  if (index != null) active.value = index;
  zoom.value = false;
}
async function showEvent(inbound: boolean) {
  if (inbound && !incoming.length) return;
  switchView(inbound, inbound ? undefined : 0);
  await nextTick();
  const control = canvas.value?.closest('section')?.querySelector<HTMLElement>('.tabs [aria-pressed=true], .controls input');
  control?.focus({ preventScroll: true });
  canvas.value?.scrollIntoView({ block: 'center' });
}
defineExpose({
  receiving,
  showingOpening: computed(() => !receiving.value && selected.value === 0),
  showOpening: () => showEvent(false),
  showIncoming: () => showEvent(true),
});
const scale = computed(() => zoom.value ? (hit.value ? props.map.size / 100 : 5) : 1);
const origin = computed(() => {
  const start = (value: number) => clamp(value * scale.value - .5, scale.value - 1);
  if (!zoom.value) return { x: 0, y: 0 };
  // Hold the view still while comparing two positions.
  const a = current.value, b = hit.value || alternate.value == null ? a : shots[alternate.value];
  return { x: start((a.x + b.x) / 2), y: start((a.y + b.y) / 2) };
});
const x = (n: number) => (n * scale.value - origin.value.x) * 500;
const y = (n: number) => (n * scale.value - origin.value.y) * 500;
const at = (p: MapPoint) => 'translate(' + x(p.x) + ' ' + y(p.y) + ')';
const arrowLength = computed(() => hit.value?.from ?
  Math.hypot(hit.value.x - hit.value.from.x, hit.value.y - hit.value.from.y) * 500 * scale.value : 0);
const recentRoute = computed(() => {
  if (!zoom.value) return route;
  const from = current.value.time - 15;
  const to = Math.min(current.value.time + 4, points.value[active.value + 1]?.time ?? Infinity);
  return route.map(segment => segment.filter(p => p.time >= from && p.time <= to)).filter(segment => segment.length);
});
const line = (segments: BattleMap['route']) => segments.map(segment =>
  'M' + segment.map(p => x(p.x).toFixed(1) + ' ' + y(p.y).toFixed(1)).join('L')).join('');
const path = computed(() => line(recentRoute.value));
const overview = computed(() => line(route));
const arrows = computed(() => {
  const markers = [];
  for (const segment of recentRoute.value) {
    let last = segment[0];
    for (const p of segment) {
      const dx = x(p.x) - x(last.x), dy = y(p.y) - y(last.y);
      if (Math.hypot(dx, dy) < 38) continue;
      markers.push(at(p) + ' rotate(' + Math.atan2(dy, dx) * 180 / Math.PI + ')');
      last = p;
    }
  }
  return markers;
});
function pick(event: MouseEvent) {
  const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
  const dx = (event.clientX - rect.left) * 500 / rect.width;
  const dy = (event.clientY - rect.top) * 500 / rect.height;
  const distances = points.value.map(p => Math.hypot(x(p.x) - dx, y(p.y) - dy));
  const nearest = Math.min(...distances);
  if (nearest > 20) return;
  // Clicking again cycles through shots from the same spot.
  const candidates = distances.flatMap((d, i) => d <= nearest + 3 ? [i] : []);
  active.value = candidates[(candidates.indexOf(active.value) + 1) % candidates.length];
}
</script>

<template>
  <section class="replay-map" :aria-label="$t('Route and shots')">
    <div class="spread">
      <h4 class="eyebrow">{{ $t('Route and shots') }}</h4>
      <button v-if="current" class="action" :aria-pressed="zoom" @click="zoom = !zoom">
        <Icon name="coach" /> {{ zoom ? $t('Show full map') : hit ? $t('Zoom in on hit') : $t('Zoom in on shot') }}
      </button>
    </div>
    <div v-if="incoming.length" class="tabs mb-2">
      <button :aria-pressed="!receiving" @click="switchView(false)">{{ $t('My shots') }}</button>
      <button :aria-pressed="receiving" @click="switchView(true)">{{ $t('Incoming hits') }} ({{ incoming.length }})</button>
    </div>
    <div class="field-map">
      <canvas ref="canvas" width="512" height="512" aria-hidden="true"
        :style="{ transform: 'translate(' + -100 * origin.x + '%, ' + -100 * origin.y + '%) scale(' + scale + ')' }" />
      <svg viewBox="0 0 500 500" role="img" :aria-label="hit ? $t('Incoming hits') : $t('Route and shots')" :class="{ clickable: current }" @click="pick">
        <g v-for="i in 10" :key="i" class="grid-label">
          <path :d="'M' + x(i / 10) + ' 0v500 M0 ' + y(i / 10) + 'h500'" stroke="#fff" stroke-opacity=".27" />
          <text :x="x((i - .5) / 10)" y="18">{{ columns[i - 1] }}</text>
          <text x="12" :y="y((i - .5) / 10) + 5">{{ rows[i - 1] }}</text>
        </g>
        <g stroke-linecap="round" stroke-linejoin="round" fill="none">
          <path v-if="zoom" :d="overview" stroke="#68f7ee" opacity=".35" stroke-width="2.5" />
          <path :d="path" stroke="#052832" stroke-width="6" />
          <path :d="path" stroke="#68f7ee" stroke-width="2.8" />
          <path v-for="(transform, i) of arrows" :key="i" :transform="transform"
            d="M-9 -6 4 0 -9 6 -6 0Z" fill="#68f7ee" stroke="#052832" stroke-width="1.6" />
          <circle :transform="at(route[0][0])" r="6" fill="#10212a" stroke="#68f7ee" stroke-width="3">
            <title>{{ $t('Start') }}</title>
          </circle>
          <path :transform="at(route.at(-1)!.at(-1)!)" d="M-5 -5L5 5M-5 5L5 -5" stroke="white" stroke-width="4">
            <title>{{ $t('End of route') }}</title>
          </path>
        </g>
        <circle v-for="(p, i) in points" :key="i" :cx="x(p.x)" :cy="y(p.y)" r="4.6" :fill="hit ? '#ff857d' : '#ffbc41'" stroke="#392008" stroke-width="1.8">
          <title>{{ hit ? $t('Hit {0} of {1}', i + 1, points.length) : $t('Shot {0} of {1}', i + 1, shots.length) }} · {{ shotTime(p.time) }}</title>
        </circle>
        <g v-if="shotArrow" :transform="at(shotArrow) + ' rotate(' + shotArrow.bearing + ')'" stroke="#241906" stroke-linejoin="round">
          <path d="M0 -10V-76" stroke-width="6" />
          <path d="M0 -10V-76" stroke="#ffcd55" stroke-width="3.5" stroke-dasharray="8 4" />
          <path d="M0 -94 9 -71 0 -75 -9 -71Z" fill="#ffcd55" stroke-width="2" />
        </g>
        <g v-if="hit">
          <g v-if="source" class="incoming-ray" :transform="at(hit) + ' rotate(' + source.direction + ')'" stroke="#34151b">
            <path :d="'M0 0V-' + arrowLength" stroke-width="7" />
            <path :d="'M0 0V-' + arrowLength" stroke="#ff857d" stroke-width="4" stroke-dasharray="9 3" />
            <path v-if="arrowLength > 34" d="M0 -12L-9 -32 0 -28 9 -32Z" stroke-width="2" fill="#ff857d" />
            <path :transform="'translate(0 -' + arrowLength + ')'" d="M0 -9 9 0 0 9 -9 0Z" fill="#ff857d" stroke-width="2" />
          </g>
          <g v-if="zoom && hit.rock" :transform="at(hit.rock)" class="rock">
            <path d="M-9 5 -6 -4 1 -8 8 -4 10 5 5 8 -6 8Z" fill="#c6bcff" stroke="#241c4d" stroke-width="2.5" />
          </g>
          <circle :transform="at(hit)" r="10" stroke="#34151b" stroke-width="6" fill="#ff857d" />
          <circle :transform="at(hit)" r="10" stroke="white" stroke-width="3" fill="none" />
        </g>
        <g v-if="shot && zoom && alternate != null" :transform="at(shots[alternate])" class="grid-label">
          <circle r="9" stroke="#fff" stroke-dasharray="4 2" stroke-width="2.5" fill="none" />
          <text y="-15">{{ alternate + 1 }}</text>
        </g>
        <g v-if="shot" :transform="at(shot)" stroke="#241906">
          <circle r="12" stroke-width="6" fill="#392008" />
          <circle r="12" stroke="white" stroke-width="3" />
          <circle r="6" fill="#ffcd55" />
        </g>
      </svg>
    </div>
    <div class="legend note">
      <span><i class="route" />{{ zoom && shot ? $t('Route near this shot') : $t('Your route') }}</span>
      <span v-if="hit"><i class="point received" />{{ $t('Where you were hit') }}</span>
      <span v-if="hit?.from"><Icon name="next" class="negative" />{{ $t('Incoming fire') }}</span>
      <span v-if="comparedShot"><Icon name="next" class="text-gold" />{{ $t('Your shot') }}</span>
      <span v-if="zoom && hit?.rock"><i class="point stone" />{{ $t('Rock') }}</span>
      <span v-if="shot"><i class="point" />{{ $t('Firing positions') }}</span>
      <span v-if="shot"><Icon name="next" class="text-gold" />{{ $t('Shot direction') }}</span>
    </div>
    <div v-if="current" class="controls">
      <button class="btn" :disabled="active === 0" :aria-label="hit ? $t('Previous hit') : $t('Previous shot')" @click="active--">
        <Icon name="chev" class="rotate-180" />
      </button>
      <div>
        <div class="spread">
          <b>{{ stepLabel }}</b>
          <b :class="hit ? 'negative' : 'text-gold'">{{ shotTime(current.time) }} · {{ sector }}</b>
        </div>
        <input v-if="points.length > 1" v-model.number="active" type="range" min="0" :max="points.length - 1"
          :aria-label="hit ? $t('Select a hit') : $t('Select a shot')"
          :aria-valuetext="stepLabel" />
      </div>
      <button class="btn" :disabled="active === points.length - 1" :aria-label="hit ? $t('Next hit') : $t('Next shot')" @click="active++">
        <Icon name="chev" />
      </button>
    </div>
    <div v-if="hit" class="position received" aria-live="polite">
      <p class="spread"><b>{{ hit.name }}</b><b class="negative">−{{ number(hit.lost) }} HP</b></p>
      <template v-if="source">
        <p>{{ $t('The shot came from {0}, about {1} m away.', source.sector, number(source.range)) }}</p>
        <p v-if="source.otherSector" class="tip">{{ $t('You also took a hit from {0} near this spot in the previous 12 seconds. Before peeking again, cut off one of those two angles.', source.otherSector) }}</p>
        <p v-else-if="source.angle != null && Math.abs(source.angle) >= 45" class="tip">
          {{ Math.abs(source.angle) >= 135 ? $t('The hit came from behind relative to your shot. Check the opposite approach before peeking again.')
            : source.angle < 0 ? $t('The hit came from about {0}° to the left of your shot. Keep that side covered next time you peek.', Math.round(-source.angle / 5) * 5)
              : $t('The hit came from about {0}° to the right of your shot. Keep that side covered next time you peek.', Math.round(source.angle / 5) * 5) }}
        </p>
        <p v-if="source.rock">
          {{ source.rock.left ? $t('Facing the shooter, a rock was on your left. The marked point is about {0} m away.', source.rock.metres)
            : $t('Facing the shooter, a rock was on your right. The marked point is about {0} m away.', source.rock.metres) }}
          {{ $t('The model alone cannot tell us whether it would have stopped the shell.') }}
        </p>
        <button v-if="source.rock && !zoom" class="action" @click="zoom = true">{{ $t('Show rock on map') }} <Icon name="next" /></button>
      </template>
      <p v-else>{{ $t('The replay identifies the tank that hit you, but its firing position is uncertain. Only your position is marked.') }}</p>
      <button v-if="beforeHit != null" class="action" @click="switchView(false, beforeHit)">
        {{ $t('Show my shot {0}', beforeHit + 1) }} <Icon name="next" />
      </button>
    </div>
    <template v-else-if="shot">
      <div class="position" aria-live="polite">
        <p v-if="shot.lost">
          <b class="negative">{{ shot.lossDelay != null && shot.lossDelay >= .1
            ? $t('You lost {0} HP within about {1} s of firing.', number(shot.lost), fixed(shot.lossDelay, 1))
            : $t('You lost {0} HP shortly after firing.', number(shot.lost)) }}</b>
          <template v-if="shot.moved != null">{{ ' ' }}
            {{ shot.moved < 1 ? $t('Your tank barely moved in that time.')
              : $t('By then you had moved about {0} m from your firing position.', fixed(shot.moved, 1)) }}
          </template>
        </p>
        <p v-else-if="shot.lost === 0">
          <b class="positive">{{ $t('You took no damage immediately after this shot.') }}</b>
          <span v-if="shot.moved != null && shot.moved >= 15"> {{ $t('You moved {0} m away after firing.', Math.round(shot.moved)) }}</span>
        </p>
        <p v-if="context.count >= 3">{{ $t('In the last minute you fired {0} times within 15 m of this spot.', context.count) }}</p>
        <p v-if="shot.ridge">{{ $t('About {0} m ahead of the gun, the ground was {1} m higher than under your tank. That rise may have screened the lower hull in the direction you fired.', shot.ridge.distance, fixed(shot.ridge.height, 1)) }}</p>
        <p v-else-if="shot.ridge === null">{{ $t('The terrain profile shows no clear screen between 5 and 35 m ahead of the gun.') }}</p>
        <p v-if="incomingAfterShot?.angle != null && Math.abs(incomingAfterShot.angle) >= 45" class="tip">
          {{ $t('The shot that hit you came from a different direction. Before peeking again, check sector {0} as well.', incomingAfterShot.sector) }}
        </p>
        <template v-else-if="context.comparison">
          <p class="tip">{{ $t('You fired in a similar direction {0} m away. A rise there may have screened your lower hull. If that spot is still safe, try firing from there.', context.comparison.metres) }}</p>
        </template>
        <p v-else-if="shot.lost && context.repeatedLoss" class="tip">{{ $t('You lost HP after more than one shot here. Next time, move to a different firing angle before peeking again.') }}</p>
        <p v-else-if="shot.lost && shot.moved != null && shot.moved <= 8" class="tip">{{ $t('Next time, leave room to reverse. Pull back behind cover as soon as you fire and reload there.') }}</p>
        <p v-else-if="shot.lost" class="tip">{{ $t('Before the next shot, choose a spot where you can break the enemy’s line of fire with a short move.') }}</p>
        <p v-else-if="shot.ridge" class="tip">{{ $t('On a crest like this, ease forward just until you can fire, then reverse down the slope.') }}</p>
        <p v-else-if="context.count >= 3" class="tip">{{ $t('If you get spotted here, change your angle before the next shot so the enemy has to aim again.') }}</p>
        <p v-else-if="shot.ridge === null" class="tip">{{ $t('Before firing, leave yourself a way out. If you have nowhere to pull back, change position first.') }}</p>
        <button v-if="afterShot != null" class="action" @click="switchView(true, afterShot)">
          {{ incoming[afterShot].from ? $t('Show hit from {0}', incoming[afterShot].name)
            : $t('Review hit from {0}', incoming[afterShot].name) }} <Icon name="next" />
        </button>
        <button v-if="alternate != null" class="action" @click="compare">
          {{ $t('Compare with shot {0}', alternate + 1) }} <Icon name="next" />
        </button>
      </div>
    </template>
    <p v-else class="mt-2">{{ map.shotsVerified ? $t('You did not fire in this battle.') : $t('The shots could not be matched reliably to your route.') }}</p>
    <div class="note mt-2">
      <p v-if="hit">{{ $t('Only confirmed direct hits that cost you HP are listed. Arrows show the approximate direction of fire.') }}</p>
      <p v-if="shot?.lost != null">{{ $t('We check up to four seconds after you fire, stopping at your next shot.') }}</p>
      <p v-if="map.olderMap">{{ $t('The installed map version may differ from the replay, so terrain is not assessed.') }}</p>
      <p v-else-if="shot?.ridge !== undefined">{{ $t('Only the ground profile in the direction you fired is checked. The coach cannot tell whether a rock, a building or the terrain blocked an incoming shot.') }}</p>
      <p v-else-if="shot">{{ $t('There is too little information to assess cover for this shot.') }}</p>
    </div>
  </section>
</template>

<style scoped>
.replay-map { max-width: clamp(350px, 52vh, 510px); margin-inline: auto; }
.position button { color: var(--gold); padding-left: 0; }
button { min-height: 44px; min-width: 44px; padding-inline: 8px; }
.field-map { position: relative; aspect-ratio: 1; background: #203239; border-radius: 5px; overflow: hidden; }
canvas, .field-map svg { position: absolute; inset: 0; width: 100%; height: 100%; transform-origin: 0 0; }
canvas { opacity: .88; }
.clickable { cursor: crosshair; }
.grid-label { font-weight: 700; font-size: 15px; fill: #fff; text-anchor: middle; }
.grid-label text { paint-order: stroke; stroke: #112128; stroke-width: 3px; }
.legend, .legend span { display: flex; align-items: center; gap: .38rem; }
.legend { flex-wrap: wrap; column-gap: 1rem; padding: 8px 0; }
.route { width: 17px; height: 3px; background: #68f7ee; outline: 1px solid #052832; }
.point { width: 9px; height: 9px; border-radius: 50%; background: #ffbc41; outline: 1px solid #392008; }
.point.received { background: #ff857d; }
.point.stone { background: #c6bcff; border-radius: 2px; }
.tabs button { flex: 1 1 auto; }
.tabs button:last-child[aria-pressed='true'] { color: var(--bad); border-color: var(--bad); }
.position.received { border-color: var(--bad); }
.controls { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; margin: 4px 0 12px; }
input { accent-color: var(--gold); width: 100%; display: block; min-width: 0; height: 24px; cursor: pointer; }
.position { padding: .75rem; background: var(--sub); border-left: 3px solid var(--gold); }
.position p + p { margin-top: .25rem; }
.tip { font-weight: 700; }
</style>
