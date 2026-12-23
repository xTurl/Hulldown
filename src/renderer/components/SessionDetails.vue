<script setup lang="ts">
import type { SessionFigures } from '../../shared/types';
import { number, signed, assistedRating } from '../utils/format';
defineProps<{ stats: SessionFigures; full: number }>();
</script>
<template>
  <dl class="details">
    <div>
      <dt>WN8 + assist</dt>
      <dd>{{ stats.wnx == null ? '—' : number(stats.wnx) }}</dd>
    </div>
    <div>
      <dt>Frags / battle</dt>
      <dd>{{ stats.avgFrags.toFixed(2) }}</dd>
    </div>
    <div>
      <dt>Net credits</dt>
      <dd :class="{ negative: stats.totalNetCredits < 0 }">{{ full ? signed(stats.totalNetCredits) : '—' }}</dd>
    </div>
    <div>
      <dt>Total damage</dt>
      <dd>{{ number(stats.totalDamage) }}</dd>
    </div>
    <div>
      <dt>Total frags</dt>
      <dd>{{ number(stats.totalFrags) }}</dd>
    </div>
    <div>
      <dt>Spots / battle</dt>
      <dd>{{ stats.avgSpots.toFixed(2) }}</dd>
    </div>
  </dl>
  <p>
    WN8 rates damage, frags, spotting, defence and wins against tank expectations. Compare it over several
    battles.
  </p>
  <p class="note">{{ assistedRating }}</p>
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
</style>
