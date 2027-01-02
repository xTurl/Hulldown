<script setup lang="ts">
import TankTier from '../TankTier.vue';
import { computed, ref } from 'vue';
import type { EconomyFigures, EconomyTank } from '../../../shared/types/economy';
import { number } from '../../utils/format';
import { percent } from './metrics';
import TankThumbnail from '../TankThumbnail.vue';
const props = defineProps<{ totals: EconomyFigures; tanks: EconomyTank[] }>();
const showDetails = ref(false);
const split = computed(() => showDetails.value && props.totals.detailed > 0);
const hasCombined = computed(() => props.totals.detailed < props.totals.battles);
const total = computed(() => props.totals.gross - props.totals.net);
const items = computed(() => {
  const s = props.totals;
  return [
    { label: 'Ammunition', unknown: !s.detailed, cost: s.ammo, color: 'var(--gold)' },
    { label: 'Repairs', cost: s.repairs, color: 'var(--bar)' },
    { label: 'Consumables', unknown: !s.detailed, cost: s.consumables, color: 'var(--good)' },
    { label: 'Ammo and consumables reported together', cost: s.unsplit, color: 'var(--faint)' },
  ].filter((_, i) => i < 3 || hasCombined.value);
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
    <p class="note">
      {{ $t('Reports with separate ammunition and consumable costs · {0} of {1}', number(totals.detailed), number(totals.battles)) }}
    </p>
  </section>
  <div class="spread mt-6 mb-3">
    <h3 class="section-title">{{ $t('Expenses by vehicle') }}</h3>
    <label v-if="totals.detailed" class="tools note cost-details">
      <input v-model="showDetails" type="checkbox" />
      {{ $t('Show ammunition and consumables separately') }}
    </label>
  </div>
  <div class="table-wrap">
    <table class="data-table expenses" :aria-label="$t('Expenses by vehicle')">
      <thead><tr>
        <th scope="col">{{ $t('Vehicle') }}</th>
        <th scope="col">{{ $t('Battles') }}</th>
        <th scope="col" aria-sort="descending">{{ $t('Total expenses') }}</th>
        <th scope="col">{{ $t('Avg. per battle') }}</th>
        <th scope="col" class="repairs">{{ $t('Repairs') }}</th>
        <template v-if="split">
          <th scope="col">{{ $t('Ammunition') }}</th>
          <th scope="col">{{ $t('Consumables') }}</th>
          <th v-if="hasCombined" scope="col">{{ $t('Ammo and consumables reported together') }}</th>
        </template>
        <th v-else scope="col">{{ $t('Ammunition and consumables') }}</th>
      </tr></thead>
      <tbody>
        <tr v-for="t in ranked" :key="t.key">
          <th scope="row">
            <b class="flex items-center gap-2"><TankThumbnail :image-key="t.key" :type="t.type" /><TankTier :image-key="t.key" :tier="t.tier" :tank-id="t.tankId" />{{ t.name }}</b>
          </th>
          <td :data-label="$t('Battles')">{{ number(t.battles) }}</td>
          <td :data-label="$t('Total expenses')"><b>{{ number(cost(t)) }}</b></td>
          <td :data-label="$t('Avg. per battle')">{{ number(Math.round(cost(t) / t.battles)) }}</td>
          <td class="repairs" :data-label="$t('Repairs')">{{ number(t.repairs) }}</td>
          <template v-if="split">
            <td :data-label="$t('Ammunition')">{{ t.detailed ? number(t.ammo) : '—' }}</td>
            <td :data-label="$t('Consumables')">{{ t.detailed ? number(t.consumables) : '—' }}</td>
            <td v-if="hasCombined" :data-label="$t('Ammo and consumables reported together')">{{ number(t.unsplit) }}</td>
          </template>
          <td v-else :data-label="$t('Ammunition and consumables')">{{ number(cost(t) - t.repairs) }}</td>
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
.expenses { font-variant-numeric: tabular-nums }
.expenses thead th { white-space: normal; padding-block: 8px }
.expenses tbody th { position: static; background: none; font-size: inherit; color: inherit; white-space: normal; overflow-wrap: anywhere }
.cost-details { cursor: pointer; min-height: 44px; gap: 8px; flex-wrap: nowrap }
.cost-details input { accent-color: var(--gold) }
@media (min-width: 721px) { .expenses .repairs { border-left: 1px solid var(--line) } }
@media (max-width: 720px) {
  .expenses thead { position: absolute; clip-path: inset(50%); width: 1px; overflow: hidden }
  .expenses tbody, .expenses tr { display: block }
  .expenses tbody tr { padding: 6px; border-bottom: 1px solid var(--control) }
  .expenses tbody :is(td, th) { display: block; height: auto; padding-block: 4px; border: 0 }
  .expenses tbody td[data-label] { display: flex; justify-content: space-between; gap: 8px }
  .expenses td[data-label]::before { content: attr(data-label); color: var(--muted); text-align: left; white-space: normal }
  .breakdown { grid-template-columns: 1fr }
  .item { font-size: 13px; grid-template-columns: 1fr auto 52px }
}
</style>
