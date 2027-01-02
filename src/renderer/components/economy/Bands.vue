<script setup lang="ts">
import { romanTier } from '../../../shared/utils/vehicles';
import { computed } from 'vue';
import type { EconomyBand } from '../../../shared/types/economy';
import { number, signed } from '../../utils/format';
import { color } from './metrics';

const props = defineProps<{ bands: EconomyBand[]; group: 'distribution' | 'tiers' | 'damage' }>();
const count = computed(() => props.group === 'distribution');
const maximum = computed(() => Math.max(1, ...props.bands.map(b => count.value ? b.battles : Math.abs(b.average))));
function range(n: number) {
  if (props.group === 'tiers') return n ? romanTier(n) : '?';
  if (count.value && n === -100000) return '< ' + number(-75000);
  if (n === (count.value ? 100000 : 5000)) return '≥ ' + number(n);
  return number(n) + ' … ' + number(n + (count.value ? 24999 : 999));
}
</script>
<template>
  <div>
    <div class="spread note mb-3">
      <b>{{ $t(group === 'tiers' ? 'Tier' : count ? 'Net credits' : 'Damage') }}</b>
      <span>{{ $t(count ? 'Battles' : 'Net / battle') }}</span>
    </div>
    <div v-for="b in bands" :key="b.start" class="band">
      <span>{{ range(b.start) }} <small v-if="!count" class="dim">({{ b.battles }})</small></span>
      <div :class="color(count ? b.start : b.average)">
        <i :style="{ width: (count ? b.battles : Math.abs(b.average)) * 100 / maximum + '%' }" />
      </div>
      <b>{{ count ? number(b.battles) : signed(b.average) }}</b>
    </div>
  </div>
</template>
<style scoped>
div:has(> .band) { display: grid; grid-template-columns: auto 1fr auto; column-gap: 12px }
.spread, .band { grid-column: 1 / -1 }
.band { display: grid; align-items: center; grid-template-columns: subgrid; gap: 12px; min-height: 34px; font-size: 13px }
.band div { background: var(--sub) }
.band i { display: block; height: 7px; background: currentColor }
.band b { min-width: 62px; text-align: right }
</style>
