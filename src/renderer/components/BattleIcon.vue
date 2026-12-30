<script setup lang="ts">
import { computed, inject } from 'vue';
import type { ShellType, ShotEffect } from '../../shared/types/battle-map';
import { battleIcons } from '../composables/useBattleIcons';

const props = defineProps<{ effects?: ShotEffect[]; ammo?: ShellType }>();
const icons = inject(battleIcons, undefined);
const image = computed(() => {
  const set = icons?.value;
  if (!set) return undefined;
  if (props.ammo) return set[props.ammo];
  for (const effect of props.effects ?? []) {
    if (effect === 'deflectedBlocked') return set.blocked;
    if (effect === 'ricochet' || effect === 'blocked' || effect === 'trackDamaged' || effect === 'critical') return set[effect];
  }
  return undefined;
});
</script>

<template>
  <img v-if="image" :key="image" :src="image" :class="{ ammo }" alt="" @error="($event.target as HTMLImageElement).hidden = true" />
</template>

<style scoped>
img { display: inline-block; vertical-align: middle; object-fit: contain; width: 20px; height: 20px; margin-right: 4px; }
img:not(.ammo) { filter: drop-shadow(0 1px 2px #141517); }
.ammo { width: 24px; height: 24px; background: #a4afb7; border-radius: 4px; }
img[hidden] { display: none; }
</style>
