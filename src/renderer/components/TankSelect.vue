<script setup lang="ts">
import { computed } from 'vue';
import TankThumbnail from './TankThumbnail.vue';
import TankTier from './TankTier.vue';
import NationFlag from './NationFlag.vue';
import { vehicleImageKey } from '../../shared/utils/vehicles';

interface Choice {
  key: string;
  name: string;
  value?: string | number;
  tankId?: number;
  tier?: number;
  type?: string;
  disabled?: boolean;
  note?: string | number;
}

const props = defineProps<{ tanks: Choice[]; allLabel?: string; emptyValue?: string; fallback?: string }>();
const model = defineModel<string | number>();
const selected = computed(() => props.tanks.find(t => (t.value ?? t.key) === model.value));
const missing = computed(() => model.value != null && model.value !== props.emptyValue && !selected.value);
const label = computed(() => selected.value?.name ?? (missing.value ? props.fallback || String(model.value) : props.allLabel));
const individual = (tank: Choice) => tank.key !== 'frontline:multiple' && (tank.tankId || vehicleImageKey.test(tank.key.replace(':', '-')));
</script>

<template>
  <select v-model="model" class="field illustrated tank-select" :title="label">
    <button type="button">
      <template v-if="selected && individual(selected)">
        <TankThumbnail :image-key="selected.key" :tank-id="selected.tankId" :type="selected.type" />
        <TankTier :image-key="selected.key" :tank-id="selected.tankId" :tier="selected.tier" />
      </template>
      <span class="truncate">{{ label }}</span>
      <small v-if="selected?.note != null">{{ selected.note }}</small>
    </button>
    <option v-if="allLabel" :value="emptyValue">{{ allLabel }}</option>
    <option v-if="missing" :value="model">{{ label }}</option>
    <option v-for="tank of tanks" :key="tank.value ?? tank.key" :value="tank.value ?? tank.key" :disabled="tank.disabled" :title="tank.name">
      <span class="tank-name">{{ tank.name }}</span>
      <template v-if="individual(tank)">
        <TankThumbnail :image-key="tank.key" :tank-id="tank.tankId" :type="tank.type" />
        <TankTier :image-key="tank.key" :tank-id="tank.tankId" :tier="tank.tier" />
        <NationFlag :image-key="tank.key" />
      </template>
      <small v-if="tank.note != null">{{ tank.note }}</small>
    </option>
  </select>
</template>

<style scoped>
.tank-select { width: 218px; }
.tank-select button .thumbnail { width: 44px; height: 30px; }
.tank-select button:has(.thumbnail) { margin-left: -6px; }
.tank-select option .thumbnail { order: -2; }
.tank-select option .tank-tier { order: -1; width: 24px; text-align: center; }
.tank-name { flex: 1; overflow-wrap: anywhere; }
small { color: var(--muted); font-size: 12px; }
</style>
