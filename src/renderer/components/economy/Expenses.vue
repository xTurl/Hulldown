<script setup lang="ts">
import { computed } from 'vue';
import type { EconomyFigures, EconomyTank } from '../../../shared/types/economy';
import { number } from '../../utils/format';
import { percent } from './metrics';
const props = defineProps<{ totals: EconomyFigures; tanks: EconomyTank[] }>();
const total = computed(() => props.totals.gross - props.totals.net);
const items = computed(() => {
  const s = props.totals;
  return [
    { label: 'Ammunition', unknown: !s.detailed, cost: s.ammo, color: 'var(--gold)' },
    { label: 'Repairs', cost: s.repairs, color: 'var(--bar)' },
    { label: 'Consumables', unknown: !s.detailed, cost: s.consumables, color: 'var(--good)' },
    { label: 'Unitemised', cost: s.unsplit, color: 'var(--faint)' },
  ].filter((_, i) => i < 3 || s.detailed < s.battles);
});
const ring = computed(() => {
  if (!total.value) return 'var(--line)';
  let start = 0;
  return 'conic-gradient(' + items.value.map(item => {
    const end = start + item.cost * 100 / total.value;
    const stop = item.color + ' ' + start + '% ' + end + '%';
    start = end;
    return stop;
  }).join(',') + ')';
});
const cost = (t: EconomyTank) => t.gross - t.net;
const ranked = computed(() => [...props.tanks].sort((a,b) => cost(b) - cost(a)));
</script>
<template>
  <section class="panel">
    <h3 class="section-title">{{ $t('Where the credits went') }}</h3>
    <div class="breakdown">
      <div class="donut" :style="{ background: ring }">
        <div><span class="metric-label">{{ $t('Expenses') }}</span><strong>{{ number(total) }}</strong></div>
      </div>
      <div>
        <div v-for="item in items" :key="item.label" class="item">
          <span><i :style="{ background: item.color }" />{{ $t(item.label) }}</span>
          <b>{{ item.unknown ? '—' : number(item.cost) }}</b>
          <span class="note">{{ total && !item.unknown ? percent(100 * item.cost / total) : '—' }}</span>
        </div>
      </div>
    </div>
    <p class="note">{{ $t('{0} of {1} reports include a cost breakdown.', number(totals.detailed), number(totals.battles)) }}
      <template v-if="totals.detailed < totals.battles">{{ $t('Older reports may combine ammunition and consumables. Their combined cost is listed separately.') }}</template>
    </p>
  </section>
  <div class="spread mt-6 mb-3">
    <h3 class="section-title">{{ $t('Expenses by vehicle') }}</h3>
    <span class="note">{{ $t('Totals in credits, sorted by cost') }}</span>
  </div>
  <div class="table-wrap">
    <table class="data-table">
      <thead><tr>
        <th>{{ $t('Vehicle') }}</th><th>{{ $t('Itemised reports') }}</th><th>{{ $t('Ammunition') }}</th>
        <th>{{ $t('Repairs') }}</th><th>{{ $t('Consumables') }}</th><th>{{ $t('Unitemised') }}</th>
        <th>{{ $t('Per battle') }}</th><th>{{ $t('Expenses') }}</th>
      </tr></thead>
      <tbody>
        <tr v-for="t in ranked" :key="t.key">
          <td>{{ t.name }}</td><td>{{ t.detailed }}/{{ t.battles }}</td>
          <td>{{ t.detailed ? number(t.ammo) : '—' }}</td><td>{{ number(t.repairs) }}</td>
          <td>{{ t.detailed ? number(t.consumables) : '—' }}</td><td>{{ number(t.unsplit) }}</td>
          <td>{{ number(Math.round(cost(t) / t.battles)) }}</td><td><b>{{ number(cost(t)) }}</b></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
<style scoped>
.breakdown { display: grid; grid-template-columns: 35% 1fr; align-items: center; gap: 20px; margin-block: 18px }
.donut { width: min(100%, 210px); margin: auto; aspect-ratio: 1; border-radius: 50%; display: grid; place-items: center }
.donut div { width: 80%; aspect-ratio: 1; background: var(--card); border-radius: 50%; display: grid; align-content: center; text-align: center }
strong { font: 800 24px/1.2 var(--display) }
.item { display: grid; grid-template-columns: 1fr auto 70px; text-align: right; gap: 8px; align-items: center; border-bottom: 1px solid var(--line); padding-block: 12px }
.item span:first-child { text-align: left }
i { display: inline-block; width: 10px; height: 10px; margin-right: 8px }
@media (max-width: 720px) { .breakdown { grid-template-columns: 1fr } .item { font-size: 13px; grid-template-columns: 1fr auto 52px } }
</style>
