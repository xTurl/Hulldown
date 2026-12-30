<script setup lang="ts">
import type { ShellType } from '../../shared/types/battle-map';

defineProps<{ ammo: ShellType }>();
const names: Record<ShellType, string> = {
  AP: 'Armor-piercing shell',
  APCR: 'Armor-piercing composite rigid shell',
  HEAT: 'High-explosive anti-tank shell',
  HE: 'High-explosive shell',
};
</script>

<template>
  <abbr :title="$t(names[ammo])">{{ ammo }}</abbr>
</template>

<style scoped>
abbr {
  display: inline-block; min-width: 38px; padding: 1px 3px; border: 1px solid var(--line); border-radius: 4px;
  background: var(--sub); color: var(--muted); font-size: 11px; font-weight: 700; line-height: 15px;
  text-align: center; text-decoration: none; letter-spacing: normal;
}
</style>
