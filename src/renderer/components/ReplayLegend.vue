<script setup lang="ts">
import { ref } from 'vue';
import { TANK_TYPE_LABELS } from '../utils/tankDisplay';
import { recentSeconds, supportRadius } from '../../shared/utils/replay-positions';
import type { ReplayLayers } from '../composables/useReplayLayers';
import ReplayTankIcon from './ReplayTankIcon.vue';
import ReplayGun from './ReplayGun.vue';
import ReplayHealth from './ReplayHealth.vue';
import Icon from './Icon.vue';

defineProps<{ allies: boolean; enemies: boolean; hasAllies: boolean; hasEnemies: boolean; layers: ReplayLayers }>();
defineEmits<{ toggle: [ally: boolean]; toggleLayer: [key: keyof ReplayLayers] }>();
const legend = ref<HTMLDialogElement>();
// Chromium can move focus to the document between the last and first
// controls. In that gap Space would scroll the report behind the dialog.
const closeButton = ref<HTMLButtonElement>();
const lastLayer = ref<HTMLInputElement>();
</script>

<template>
  <div class="legend note">
    <span><i class="you" />{{ $t('You') }}</span>
    <label v-if="hasAllies" class="green"><input type="checkbox" :checked="allies" @change="$emit('toggle', true)" />{{ $t('Allies') }}</label>
    <label v-if="hasEnemies" class="red"><input type="checkbox" :checked="enemies" @change="$emit('toggle', false)" />{{ $t('Enemies') }}</label>
    <button class="action" aria-haspopup="dialog" @click="legend?.showModal()"><Icon name="info" />{{ $t('Legend and layers') }}</button>
    <dialog ref="legend" closedby="any" :aria-label="$t('Map legend')">
      <div class="spread">
        <h4 class="section-title">{{ $t('Legend and layers') }}</h4>
        <button ref="closeButton" autofocus :aria-label="$t('Close')" @click="legend?.close()"
          @keydown.shift.tab.prevent="lastLayer?.focus()"><Icon name="close" /></button>
      </div>
      <p>{{ $t('Layer settings are saved for future replays and do not change coaching.') }}</p>
      <template v-if="hasEnemies">
        <label class="layer">
          <span class="last-known"><ReplayTankIcon type="mediumTank" /></span>
          {{ $t('Last known enemy positions') }}
          <input type="checkbox" :checked="layers.lastKnown" @change="$emit('toggleLayer', 'lastKnown')" />
        </label>
        <label class="layer timer">
          <span aria-hidden="true">7&thinsp;s</span>
          {{ $t('Seconds since last sighting') }}
          <input type="checkbox" :checked="layers.timers" :disabled="!layers.lastKnown" @change="$emit('toggleLayer', 'timers')" />
        </label>
        <p>{{ $t('Grey markers stay at the last known position. Coach treats that location as a possible threat for {0} s.', recentSeconds) }}</p>
      </template>
      <div class="key paths">
        <label>
          <svg width="32" height="32" viewBox="-18 -18 36 36" color="#85ffad" aria-hidden="true">
            <ReplayHealth :hp="{ current: 65, max: 100 }" />
            <ReplayTankIcon type="heavyTank" x="-9.5" y="-9.5" width="19" height="19" style="--outline: #0a3623" />
          </svg>
          {{ $t('HP rings') }}
          <input type="checkbox" :checked="layers.health" @change="$emit('toggleLayer', 'health')" />
        </label>
        <label>
          <svg width="32" height="32" viewBox="-16 -21 38 38" class="red" aria-hidden="true">
            <ReplayTankIcon type="mediumTank" x="-14" y="-14" width="28" height="28" />
            <ReplayGun :bearing="45" />
          </svg>
          {{ $t('Gun directions') }}
          <input type="checkbox" :checked="layers.guns" @change="$emit('toggleLayer', 'guns')" />
        </label>
        <label><i class="you" />{{ $t('Your route') }}
          <input type="checkbox" :checked="layers.route" @change="$emit('toggleLayer', 'route')" /></label>
        <label v-if="hasAllies"><i class="near" />{{ $t('Support radius ({0} m)', supportRadius) }}
          <input type="checkbox" :checked="layers.radius" @change="$emit('toggleLayer', 'radius')" /></label>
        <label><i class="shot" />{{ $t('Your shot') }}
          <input type="checkbox" :checked="layers.shots" @change="$emit('toggleLayer', 'shots')" /></label>
        <label><i class="hit" />{{ $t('Incoming hits') }}
          <input type="checkbox" :checked="layers.hits" @change="$emit('toggleLayer', 'hits')" /></label>
        <label v-if="hasAllies || hasEnemies"><i class="trail" />{{ $t('Tracked vehicle trail') }}
          <input type="checkbox" :checked="layers.trail" @change="$emit('toggleLayer', 'trail')" /></label>
        <label><i class="move" />{{ $t('Suggested direction') }}
          <input ref="lastLayer" type="checkbox" :checked="layers.direction" @change="$emit('toggleLayer', 'direction')"
            @keydown.tab.exact.prevent="closeButton?.focus()" /></label>
      </div>
      <div class="key">
        <span class="green"><i class="dot" />{{ $t('Allies') }}</span>
        <span class="red"><i class="dot" />{{ $t('Enemies') }}</span>
        <span class="platoon"><i class="dot" />{{ $t('Your platoon') }}</span>
        <span><i class="you" />{{ $t('You') }}</span>
        <span><i class="ring" />{{ $t('Tracked vehicle') }}</span>
      </div>
      <div class="key">
        <span v-for="(label, type) of TANK_TYPE_LABELS" :key="type"><ReplayTankIcon :type="String(type)" />{{ $t(label) }}</span>
        <span><ReplayTankIcon />{{ $t('Unknown class') }}</span>
      </div>
      <p>{{ $t('The coloured arc shows remaining HP. Select a tank for exact numbers. No ring means the replay lacks reliable HP data.') }}</p>
      <p>{{ $t('The small pointer shows the approximate direction of the gun. It disappears when updates stop. The target is unknown.') }}</p>
      <p>{{ $t('The coloured trail shows up to 20 s of recorded movement. The bar under the map marks when the selected tank was visible.') }}</p>
      <p v-if="hasAllies || hasEnemies">{{ $t('The minimap shows distant allies and spotted enemies. These positions update less often and can be approximate.') }}</p>
      <p>{{ $t('Zoom with the mouse wheel. Hold the left mouse button and drag to move the map. Use the magnifying glass to return to the full map.') }}</p>
      <p>{{ $t('The replay does not tell us who spotted each tank.') }}</p>
      <p>{{ $t('Some positions may be missing. A nearby ally may have no clear shot.') }}</p>
    </dialog>
  </div>
</template>

<style scoped>
.legend, span, label, button { display: flex; align-items: center; justify-content: center; gap: 5px; }
.legend { flex-wrap: wrap; column-gap: 16px; }
button, label { min-height: 44px; cursor: pointer; }
.green { color: var(--good); }
.red { color: var(--bad); }
.platoon { color: var(--gold); }
.layer { border-top: 1px solid var(--line); padding-top: 8px; justify-content: start; font-weight: bold; }
.layer input, .paths input { margin-left: auto; accent-color: var(--gold); flex-shrink: 0; }
.timer { padding-top: 0; border-top: 0; }
.timer span { width: 30px; color: #c4cbd0; }
.timer:has(:disabled) { color: var(--muted); cursor: default; }
.last-known { width: 30px; height: 30px; border: 1.5px dashed #c4cbd0; border-radius: 50%; color: #c4cbd0; background: #19222b; --outline: #293038; }
.last-known svg { width: 24px; }
.spread + p, .layer + p { margin: 4px 0 12px; }
input { accent-color: currentColor; color: inherit; width: 14px; height: 14px; }
dialog { margin: auto; width: min(480px, 92vw); max-height: 85vh; overflow: auto; overscroll-behavior: contain; padding: 8px 18px 18px;
  color: var(--fg); border: 1px solid var(--control); border-radius: 8px; background: var(--card); }
dialog::backdrop { background: #02070baf; }
dialog button { min-width: 44px; }
.key { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px;
  padding: 14px 0; border-top: 1px solid var(--line); }
.key span { justify-content: start; gap: 9px; }
.paths { gap: 0 20px; padding: 6px 0; }
.paths label { justify-content: start; gap: 8px; font-weight: bold; }
.paths label svg { width: 21px; height: 21px; }
@media (max-width: 430px) { .paths { grid-template-columns: 1fr; } }
.trail { border-top: 3px solid var(--good); }
.key svg { width: 21px; flex-shrink: 0; }
i { display: inline-block; flex-shrink: 0; width: 20px; }
.you { height: 3px; background: #68f7ee; outline: 1px solid #052832; }
.you::after { content: ''; display: block; width: 10px; height: 10px; margin: -3.5px auto; border-radius: 50%; background: inherit; border: 2px solid #052832; }
.dot { height: 12px; width: 12px; margin: 0 4px; background: currentColor; border-radius: 50%; }
.near, .ring { height: 20px; border: 2px dashed var(--good); border-radius: 50%; }
.ring { border: 2px solid var(--fg); }
.shot, .hit, .move { border-top: 3px solid var(--gold); }
.hit { border-top: 3px dashed var(--bad); }
.move { border-top-style: dashed; }
.shot::after, .move::after { content: ''; display: block; width: 10px; height: 10px; border: solid var(--gold); border-width: 3px 3px 0 0; transform: translate(10px, -6.5px) rotate(45deg); }
p { color: var(--muted); margin-top: 8px; }
@media (max-width: 470px) { .legend { column-gap: 8px; font-size: 12px; } }
</style>
