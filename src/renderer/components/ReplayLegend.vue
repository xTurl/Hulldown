<script setup lang="ts">
import { TANK_TYPE_LABELS } from '../utils/tankDisplay';
import { supportRadius } from '../../shared/utils/replay-positions';
import ReplayTankIcon from './ReplayTankIcon.vue';
import ReplayGun from './ReplayGun.vue';
import ReplayHealth from './ReplayHealth.vue';
import Icon from './Icon.vue';

defineProps<{ allies: boolean; enemies: boolean; hasAllies: boolean; hasEnemies: boolean }>();
defineEmits<{ toggle: [ally: boolean] }>();
const showGuns = defineModel<boolean>('showGuns', { required: true });
const showHealth = defineModel<boolean>('showHealth', { required: true });
</script>

<template>
  <div class="legend note">
    <span><i class="you" />{{ $t('You') }}</span>
    <label v-if="hasAllies" class="green"><input type="checkbox" :checked="allies" @change="$emit('toggle', true)" />{{ $t('Allies') }}</label>
    <label v-if="hasEnemies" class="red"><input type="checkbox" :checked="enemies" @change="$emit('toggle', false)" />{{ $t('Enemies') }}</label>
    <button class="action" popovertarget="replay-key"><Icon name="info" />{{ $t('Legend') }}</button>
    <section id="replay-key" popover="auto" :aria-label="$t('Map legend')">
      <div class="spread">
        <h4 class="section-title">{{ $t('Map legend') }}</h4>
        <button popovertarget="replay-key" popovertargetaction="hide" :aria-label="$t('Close')"><Icon name="close" /></button>
      </div>
      <div class="key">
        <span class="green"><i class="dot" />{{ $t('Allies') }}</span>
        <span class="red"><i class="dot" />{{ $t('Enemies') }}</span>
        <span class="platoon"><i class="dot" />{{ $t('Your platoon') }}</span>
        <span><i class="you" />{{ $t('You') }}</span>
      </div>
      <div class="key">
        <span v-for="(label, type) of TANK_TYPE_LABELS" :key="type"><ReplayTankIcon :type="String(type)" />{{ $t(label) }}</span>
        <span><ReplayTankIcon />{{ $t('Unknown class') }}</span>
      </div>
      <label class="layer">
        <svg width="32" height="32" viewBox="-18 -18 36 36" color="#85ffad" aria-hidden="true">
          <ReplayHealth :hp="{ current: 65, max: 100 }" />
          <ReplayTankIcon type="heavyTank" x="-9.5" y="-9.5" width="19" height="19" style="--outline: #0a3623" />
        </svg>
        {{ $t('HP rings') }}
        <input v-model="showHealth" type="checkbox" />
      </label>
      <p>{{ $t('The coloured arc shows remaining HP. Select a tank for exact numbers. No ring means the replay lacks reliable HP data.') }}</p>
      <label class="layer">
        <svg width="32" height="32" viewBox="-16 -21 38 38" class="red" aria-hidden="true">
          <ReplayTankIcon type="mediumTank" x="-14" y="-14" width="28" height="28" />
          <ReplayGun :bearing="45" />
        </svg>
        {{ $t('Gun directions') }}
        <input v-model="showGuns" type="checkbox" />
      </label>
      <p>{{ $t('The small pointer shows the approximate direction of the gun. It disappears when updates stop. The target is unknown.') }}</p>
      <div class="key">
        <span><i class="you" />{{ $t('Your route') }}</span>
        <span><i class="near" />{{ $t('Allies within {0} m', supportRadius) }}</span>
        <span><i class="shot" />{{ $t('Your shot') }}</span>
        <span><i class="hit" />{{ $t('Incoming hits') }}</span>
        <span><i class="move" />{{ $t('Suggested direction') }}</span>
        <span><i class="ring" />{{ $t('Tracked vehicle') }}</span>
      </div>
      <p>{{ $t('The coloured trail shows up to 20 s of recorded movement. The bar under the map marks when the selected tank was visible.') }}</p>
      <p>{{ $t('Zoom with the mouse wheel. Hold the left mouse button and drag to move the map. Use the magnifying glass to return to the full map.') }}</p>
      <p>{{ $t('Icons move between consecutive recorded positions and disappear during gaps. The replay does not tell us who spotted each tank.') }}</p>
      <p>{{ $t('Some positions may be missing. A nearby ally may have no clear shot.') }}</p>
    </section>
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
.layer input { margin-left: auto; accent-color: var(--gold); }
.layer + p { margin: 4px 0 12px; }
input { accent-color: currentColor; color: inherit; width: 14px; height: 14px; }
section { margin: auto; width: min(440px, 92vw); max-height: 85vh; padding: 8px 18px 18px;
  color: var(--fg); border: 1px solid var(--control); border-radius: 8px; background: var(--card); }
section::backdrop { background: #02070baf; }
section button { min-width: 44px; }
.key { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px;
  padding: 14px 0; border-top: 1px solid var(--line); }
.key span { justify-content: start; gap: 9px; }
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
