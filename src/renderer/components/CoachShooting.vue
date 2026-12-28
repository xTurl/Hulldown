<script setup lang="ts">
import type { ShootingRate } from '../../shared/types';
import { number } from '../utils/format';

defineProps<{ rates?: ShootingRate[] }>();
const percent = (value: number) => number(Math.round(value * 10) / 10) + '%';
</script>

<template>
  <dl v-if="rates?.length" class="rates">
    <div v-for="rate in rates" :key="rate.kind">
      <dt>{{ $t(rate.kind === 'accuracy' ? 'Hits / shots' : 'Pens / hits') }}</dt>
      <dd>
        <span>{{ number(rate.count) }} / {{ number(rate.total) }}</span>
        <b>{{ percent(100 * rate.count / rate.total) }}</b>
      </dd>
      <dd class="track" aria-hidden="true">
        <span :style="{ width: 100 * rate.count / rate.total + '%' }" />
        <i v-if="rate.previous" :style="{ left: rate.previous.percent + '%' }" />
      </dd>
      <dd v-if="rate.previous" class="note">
        {{ $t('Previously {0}', percent(rate.previous.percent)) }} · {{ rate.previous.battles }} {{ $noun(rate.previous.battles, 'battle') }}
      </dd>
      <dd v-else-if="rate.excluded" class="note">
        {{ $t('{0} of {1} reports', rate.battles, rate.battles + rate.excluded) }}
      </dd>
    </div>
  </dl>
</template>

<style scoped>
.rates { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); margin-block: .85rem 1rem; gap: 1rem; align-items: start; }
.rates > div { display: grid; grid-template-columns: 1fr auto; gap: .3rem .6rem; align-items: baseline; }
dt { color: var(--muted); font-size: .8125rem; }
dd:first-of-type { display: flex; align-items: baseline; gap: .6rem; }
b { min-width: 3.2em; text-align: right; font: 800 1.25rem/1 var(--display); }
.track, .note { grid-column: 1 / -1; }
.track { position: relative; background: var(--line); height: 5px; }
.track span { display: block; height: 100%; background: var(--gold); }
i { position: absolute; top: -3px; height: 11px; width: 2px; margin-left: -1px; background: var(--fg); outline: 1px solid var(--card); }
</style>
