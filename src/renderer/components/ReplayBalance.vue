<script setup lang="ts">
import type { Flank, ForceCount } from '../../shared/utils/replay-flanks';
import { balanceState } from '../../shared/utils/replay-flanks';

defineProps<{ zones: (Flank & ForceCount)[]; visible: boolean; selected?: Flank['name'] }>();
defineEmits<{ toggle: []; highlight: [name: Flank['name']] }>();
const status = {
  ahead: 'Advantage', behind: 'Outnumbered', even: 'Even numbers',
  uncontested: 'No enemy recorded', unknown: 'No positions',
};
</script>

<template>
  <section class="balance" :aria-label="$t('Flank balance')">
    <div class="spread">
      <label><input type="checkbox" :checked="visible" @change="$emit('toggle')" />{{ $t('Flanks') }}</label>
      <span class="note">{{ $t('Our team incl. you / recorded enemies') }}</span>
    </div>
    <div class="bands">
      <button v-for="zone in zones" :key="zone.name" :aria-pressed="selected === zone.name"
        :class="balanceState(zone)" :title="$t('Highlight area on map')" @click="$emit('highlight', zone.name)">
        <span>{{ $t(zone.name) }}</span>
        <strong><b>{{ zone.ours }}</b> / <b>{{ zone.enemies }}</b></strong>
        <small>{{ $t(status[balanceState(zone)]) }}</small>
      </button>
    </div>
  </section>
</template>

<style scoped>
.balance { margin-bottom: 16px; }
.spread { gap: 8px; flex-wrap: wrap; }
label { min-height: 44px; cursor: pointer; display: flex; align-items: center; gap: 7px; font-weight: bold; }
input { accent-color: var(--gold); width: 15px; height: 15px; }
.bands { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
button { min-height: 58px; display: flex; align-content: center; align-items: baseline; flex-wrap: wrap; gap: 0 6px; justify-content: space-between;
  text-align: left; padding: 6px 10px 8px; background: var(--sub); border-bottom: 3px solid var(--tone, var(--line)); font-size: 13px; font-weight: bold; }
button:hover, button[aria-pressed=true] { background: var(--gold-bg); outline: 1px solid var(--gold); outline-offset: -1px; }
strong { white-space: nowrap; color: var(--muted); font-weight: 400; }
strong b { color: var(--good); font-weight: 700; font-size: 15px; }
strong b + b { color: var(--bad); }
small { width: 100%; color: var(--tone, var(--muted)); font-size: 12px; font-weight: 600; }
.ahead { --tone: var(--good); }
.behind { --tone: var(--bad); }
.even { --tone: var(--gold); }
@media (max-width: 470px) {
  .spread { gap: 0 6px; margin-bottom: 5px; }
  button { flex-direction: column; align-items: center; text-align: center; justify-content: start; padding: 6px 3px; }
}
</style>
