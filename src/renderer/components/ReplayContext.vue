<script setup lang="ts">
import { computed } from 'vue';
import type { RecordingEvents } from '../../shared/types/battle-map';
import type { BattleContext } from '../../shared/types';
import { duration, number } from '../utils/format';

const props = defineProps<{ context: BattleContext; statsOnly?: boolean; hideUnseen?: boolean;
  duels?: RecordingEvents['duels']; highlighted?: number }>();
// Saved reports may predate a corrected result. Only use the live roster
// when every sorted per-vehicle total agrees with the displayed report.
const opponents = computed(() => {
  const saved = props.context.opponents, live = props.duels;
  return live && live.length === saved.length && live.every((d, i) => {
    const row = saved[i];
    return d.dealt === row.dealt && d.taken === row.taken && d.hits === row.hits && d.pens === row.pens && d.incoming === row.incoming;
  }) ? live : saved;
});
</script>

<template>
  <div class="context">
    <template v-if="!statsOnly && context.moments.length">
      <div class="spread note">
        <b>{{ $t('Key moments') }}</b>
        <span>{{ $t('Left after event · allies / enemies') }}</span>
      </div>
      <ol>
        <li v-for="(moment, i) of context.moments" :key="i" :class="moment.kind">
          <b>{{ duration(moment.time) }}</b>
          <span v-if="moment.kind === 'alone'">{{ $t('Last ally alive') }}</span>
          <span v-else-if="moment.kind === 'kill'">{{ moment.name ? $t('You destroyed {0}', moment.name) : $t('Enemy destroyed') }}</span>
          <span v-else>{{ moment.name ? $t('Destroyed by {0}', moment.name) : $t('Your vehicle was destroyed') }}</span>
          <span class="score">{{ moment.allies }} / {{ moment.enemies }}</span>
        </li>
      </ol>
    </template>
    <p v-if="!hideUnseen && context.unseen != null" class="note">{{ $t('HP lost to unseen enemies · {0}', number(context.unseen)) }}</p>
    <details v-if="context.opponents.length" :open="statsOnly">
      <summary>{{ $t('Damage by opponent') }} · {{ context.opponents.length }}</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">{{ $t('Enemy') }}</th>
            <th scope="col">{{ $t('Dealt') }}</th>
            <th scope="col">{{ $t('HP lost') }}</th>
            <th scope="col">{{ $t('Pens / hits') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in opponents" :key="i" :class="{ matched: highlighted != null && 'slot' in row && row.slot === highlighted }">
            <th scope="row">{{ row.name }}</th>
            <td :class="{ positive: row.dealt }">{{ number(row.dealt) }}</td>
            <td :class="{ negative: row.taken }">{{ number(row.taken) }}</td>
            <td>{{ row.hits ? row.pens + ' / ' + row.hits : '—' }}</td>
          </tr>
        </tbody>
      </table>
      <p class="note">{{ $t('One row per vehicle for the entire battle. Hit order is unknown.') }}</p>
    </details>
  </div>
</template>

<style scoped>
.context { display: grid; gap: .4rem; margin-block: .9rem; font-variant-numeric: tabular-nums; }
li { display: grid; grid-template-columns: 3.2em 1fr auto; align-items: baseline; gap: .4rem; padding: .23rem 0; border-top: 1px solid var(--line); }
li span, th { overflow-wrap: anywhere; }
li b, summary { color: var(--gold); }
.kill b { color: var(--good); }
.death b { color: var(--bad); }
.score { white-space: nowrap; }
summary { display: list-item; padding-block: .65rem; min-height: 44px; cursor: pointer; font-weight: bold; }
.matched { background: var(--gold-bg); box-shadow: inset 3px 0 var(--gold); }
.matched th { color: var(--gold); padding-left: 7px; }
table { width: 100%; margin-bottom: .45rem; line-height: 1.3; font-size: .875rem; }
td, th { text-align: right; padding: .32rem .15rem; border-top: 1px solid var(--line); }
td { white-space: nowrap; }
th:first-child { text-align: left; }
thead th { overflow-wrap: normal; }
thead { color: var(--muted); font-size: .8125rem; }
@media (max-width: 400px) {
  td, th { font-size: .75rem; padding-inline: .1rem; }
}
</style>
