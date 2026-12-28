<script setup lang="ts">
import WnxValue from './WnxValue.vue';
import type { SessionFigures } from '../../shared/types';
import { fixed, number, signed, wnxDescription } from '../utils/format';
defineProps<{ stats: SessionFigures; full: number; estimated?: boolean }>();
</script>
<template>
  <dl class="details">
    <div>
      <dt>{{ $t('WNX') }}</dt>
      <dd><WnxValue :value="stats.wnx" :fallback="stats.wnxFallback" :estimated="estimated" /></dd>
    </div>
    <div>
      <dt>{{ $t('Frags / battle') }}</dt>
      <dd>{{ fixed(stats.avgFrags, 2) }}</dd>
    </div>
    <div>
      <dt>{{ $t('Net credits') }}</dt>
      <dd :class="{ negative: stats.totalNetCredits < 0 }">{{ full ? signed(stats.totalNetCredits) : '—' }}</dd>
      <dd class="sample">{{ number(full) }} {{ $noun(full, 'full report') }}</dd>
    </div>
    <div>
      <dt>{{ $t('Total damage') }}</dt>
      <dd>{{ number(stats.totalDamage) }}</dd>
    </div>
    <div>
      <dt>{{ $t('Total frags') }}</dt>
      <dd>{{ number(stats.totalFrags) }}</dd>
    </div>
    <div>
      <dt>{{ $t('Spots / battle') }}</dt>
      <dd>{{ fixed(stats.avgSpots, 2) }}</dd>
    </div>
  </dl>
  <p>
    {{ $t('WN8 rates damage, frags, spotting, defence and wins against tank expectations. Compare it over several battles.') }}
  </p>
  <p class="note">{{ $t(wnxDescription) }}</p>
</template>
<style scoped>
.details {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line);
}
dt {
  color: var(--muted);
  font-size: 13px;
}
dd {
  font: 800 30px/1.2 var(--display);
  overflow-wrap: anywhere;
}
.sample { font: inherit; color: var(--muted); font-size: 13px; }
</style>
