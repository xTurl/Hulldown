<script setup lang="ts">
import type { Flank, ForceCount } from '../../shared/utils/replay-flanks';
import { balanceState } from '../../shared/utils/replay-flanks';
import { recentSeconds } from '../../shared/utils/replay-positions';

defineProps<{ zones: (Flank & ForceCount)[]; visible: boolean; selected?: Flank['name'] }>();
defineEmits<{ toggle: []; rotate: []; highlight: [name: Flank['name']] }>();
const status = {
  ahead: 'Advantage', behind: 'Outnumbered', even: 'Even numbers',
  uncontested: 'No enemy recorded', unknown: 'No positions', incomplete: 'Missing allied positions',
  lost: 'Contact lost', uncertain: 'Balance uncertain',
};
</script>

<template>
  <section class="balance" :aria-label="$t('Flank balance')">
    <div class="spread">
      <label><input type="checkbox" :checked="visible" @change="$emit('toggle')" />{{ $t('Flanks') }}</label>
      <span class="note">{{ $t('Our team incl. you / visible enemies') }}</span>
      <button class="rotate" :title="$t(zones[0].axis === 'x' ? 'Split north to south' : 'Split west to east')" @click="$emit('rotate')">
        <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" aria-hidden="true">
          <rect x="1" y="1" width="14" height="14" rx="1" />
          <path :d="zones[0].axis === 'x' ? 'M1 5h14M1 11h14' : 'M5 1v14M11 1v14'" />
        </svg>
        {{ $t('Change split') }}
      </button>
    </div>
    <div class="bands">
      <button v-for="zone in zones" :key="zone.name" :aria-pressed="selected === zone.name"
        :class="balanceState(zone)" :title="$t('Highlight area on map')" @click="$emit('highlight', zone.name)">
        <span>{{ $t(zone.name) }}</span>
        <strong><b>{{ zone.ours }}</b> / <b>{{ zone.enemies }}</b><span v-if="zone.recent"> +{{ zone.recent }}</span></strong>
        <small>{{ $t(status[balanceState(zone)]) }}</small>
      </button>
    </div>
    <p class="note">
      {{ $t('A grey plus marks enemies lost from sight in the last {0} s.', recentSeconds) }}
    </p>
  </section>
</template>

<style scoped>
.balance { margin-bottom: 12px; }
.rotate { display: flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; color: var(--gold); min-height: 44px; }
.rotate:hover { text-decoration: underline; }
.spread { gap: 8px; flex-wrap: wrap; }
label { min-height: 44px; cursor: pointer; display: flex; align-items: center; gap: 7px; font-weight: bold; }
input { accent-color: var(--gold); width: 15px; height: 15px; }
.bands { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.bands button { min-height: 58px; display: flex; align-content: center; align-items: baseline; flex-wrap: wrap; gap: 0 6px; justify-content: space-between;
  text-align: left; padding: 6px 10px 8px; background: var(--sub); border-bottom: 3px solid var(--tone, var(--line)); font-size: 13px; font-weight: bold; }
.bands button:hover, button[aria-pressed=true] { background: var(--gold-bg); outline: 1px solid var(--gold); outline-offset: -1px; }
strong { white-space: nowrap; color: var(--muted); font-weight: 400; }
strong b { color: var(--good); font-weight: 700; font-size: 15px; }
strong b + b { color: var(--bad); }
strong span { color: var(--muted); font-weight: 700; margin-left: 2px; }
p { margin-top: 6px; }
small { width: 100%; color: var(--tone, var(--muted)); font-size: 12px; font-weight: 600; }
.ahead { --tone: var(--good); }
.behind { --tone: var(--bad); }
.even, .lost, .uncertain { --tone: var(--gold); }
@media (max-width: 470px) {
  .spread { gap: 0 6px; margin-bottom: 5px; }
  .note { order: 1; width: 100%; }
  .bands button { flex-direction: column; align-items: center; text-align: center; justify-content: start; padding: 6px 3px; }
}
</style>
