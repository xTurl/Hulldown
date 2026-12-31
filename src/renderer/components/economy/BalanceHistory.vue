<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useBalanceHistory } from './useBalanceHistory';
import { useConfigStore } from '../../stores/config';
import { useWgAccount } from '../../stores/wgAccount';
import { useScanStore } from '../../stores/scan';
import { date, clock, signed, number } from '../../utils/format';
import { balanceChanges } from './balance';
import { color } from './metrics';
import PanelDialog from '../PanelDialog.vue';

const config = useConfigStore();
const wg = useWgAccount();
const scan = useScanStore();
const owner = computed(() => config.config?.accountId ? config.config.region + ':' + config.config.accountId : '');
const { history, confirmErase, busy, failed, load } = useBalanceHistory(owner, () => void wg.run('sync'));
const failureMessage = computed(() => failed.value === 'erase'
  ? 'Could not erase history. Recording may still be enabled.'
  : 'Could not update balance history.');
const daily = ref(true);
const limit = ref(30);
const samples = computed(() => history.value?.readings ?? []);
const first = computed(() => samples.value[0]);
const last = computed(() => samples.value.at(-1));
const rows = computed(() => balanceChanges(samples.value, daily.value));
const change = computed(() => last.value && first.value ? last.value.credits - first.value.credits : 0);
const net = computed(() => samples.value.reduce((sum, s) => sum + s.net, 0));
const stamp = (at: number) => date.format(at) + ' · ' + clock.format(at);
watch([() => wg.data?.syncedAt, () => scan.battlesVersion], () => void load());
watch([daily, owner], () => { limit.value = 30; });
</script>

<template>
  <section class="ledger">
    <div class="spread">
      <h3 class="section-title">{{ $t('Credit balance history') }}</h3>
      <button v-if="history?.enabled" class="action" :disabled="!!busy" @click="confirmErase = true">{{ $t('Stop and erase history') }}</button>
    </div>
    <div v-if="failed && !confirmErase" class="error-line spread" role="alert">
      {{ $t(failureMessage) }}
      <button v-if="failed === 'read'" class="btn" @click="load()">{{ $t('Retry') }}</button>
    </div>
    <p v-if="busy && !history" class="note" role="status">{{ $t('Loading…') }}</p>
    <template v-if="history && !history.enabled">
      <div class="panel intro">
        <h4>{{ $t('What changed outside battles?') }}</h4>
        <p>{{ $t('Compare changes in WG credits with net earnings from Random Battles. WG does not provide a list of purchases.') }}</p>
        <p class="note">{{ $t('Optional. Save credit balances and sync times locally for the last 30 days. History starts when enabled and remains on this device after disconnecting until you erase it or older readings expire.') }}</p>
        <button v-if="wg.data" class="btn" :disabled="!!busy || !!wg.busy" @click="load('enable')">{{ $t('Enable local history') }}</button>
        <template v-else>
          <p class="note">{{ $t('Recording requires a WG connection. Battle earnings and manual goals work offline.') }}</p>
          <router-link class="action text-gold" to="/settings?section=wg">{{ $t('Wargaming account') }}</router-link>
        </template>
      </div>
    </template>
    <template v-if="history?.enabled">
      <div class="spread">
        <p class="note" v-if="!wg.data && !samples.length">{{ $t('Recording paused. No readings in the last 30 days.') }}</p>
        <p class="note" v-else-if="!wg.data">{{ $t('Recording paused. Saved readings are available offline.') }}</p>
        <p class="note" v-else>{{ $t('Local WG readings · Last 30 days') }}</p>
        <button v-if="wg.data" class="action" :disabled="!!wg.busy" @click="wg.run('sync')">{{ $t(wg.busy ? 'Syncing…' : 'Refresh') }}</button>
      </div>
      <p v-if="wg.state.historyFailed || wg.message" class="negative" role="status">{{ wg.message ? $t(wg.message) : $t('Could not update balance history.') }}</p>
      <p v-if="samples.length < 2" class="panel">{{ $t('Two WG readings are needed to compare balances. While connected, Hulldown checks every five minutes and after new reports.') }}</p>
      <template v-if="first && last">
        <p class="note">{{ stamp(first.at) }}<template v-if="samples.length > 1"> – {{ stamp(last.at) }}</template></p>
        <div class="figures">
          <div><span class="metric-label">{{ $t('First reading') }}</span><strong>{{ number(first.credits) }}</strong></div>
          <template v-if="samples.length > 1">
            <div><span class="metric-label">{{ $t('Last reading') }}</span><strong>{{ number(last.credits) }}</strong></div>
            <div><span class="metric-label">{{ $t('Balance change') }}</span><strong :class="color(change)">{{ signed(change) }}</strong></div>
            <div><span class="metric-label">{{ $t('Net from battles') }}</span><strong :class="color(net)">{{ signed(net) }}</strong></div>
            <div><span class="metric-label">{{ $t('Other changes') }}</span><strong :class="color(change-net)">{{ signed(change-net) }}</strong></div>
          </template>
        </div>
      </template>
      <template v-if="samples.length > 1">
        <div class="spread">
          <h4>{{ $t('Credit movements') }}</h4>
          <div class="tabs">
            <button :aria-pressed="daily" @click="daily = true">{{ $t('By day') }}</button>
            <button :aria-pressed="!daily" @click="daily = false">{{ $t('By change') }}</button>
          </div>
        </div>
        <p class="note">{{ $t('Other changes equal the balance change minus net earnings from full Random Battle reports with a known end time. Purchases, rewards, other modes, missing reports and WG delays can all affect this amount.') }}</p>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>
              <th>{{ $t('Reading') }}</th><th>{{ $t('Balance') }}</th><th>{{ $t('Balance change') }}</th>
              <th>{{ $t('Battles') }}</th><th>{{ $t('Net from battles') }}</th><th>{{ $t('Other changes') }}</th>
            </tr></thead>
            <tbody><tr v-for="r in rows.slice(0, limit)" :key="r.at">
              <th scope="row">{{ stamp(r.at) }}</th>
              <td :data-label="$t('Balance')"><b>{{ number(r.credits) }}</b></td>
              <template v-if="r.at !== first?.at">
                <td :data-label="$t('Balance change')" :class="color(r.change)">{{ signed(r.change) }}</td>
                <td :data-label="$t('Battles')">{{ r.battles }}</td>
                <td :data-label="$t('Net from battles')" :class="color(r.net)">{{ signed(r.net) }}</td>
                <td :data-label="$t('Other changes')" :class="color(r.other)">{{ signed(r.other) }}</td>
              </template>
              <td v-else colspan="4" class="note">{{ $t('First reading') }}</td>
            </tr></tbody>
          </table>
        </div>
        <button v-if="limit < rows.length" class="btn" @click="limit += 30">{{ $t('Show older changes') }}</button>
      </template>
      <PanelDialog v-if="confirmErase" :title="$t('Stop and erase history')" @close="confirmErase = false">
        <p>{{ $t('Delete all saved WG credit readings for this player and stop recording? Your goals and battle reports will stay intact.') }}</p>
        <p v-if="failed" class="negative" role="alert">{{ $t(failureMessage) }}</p>
        <template #actions><div class="tools">
          <button class="btn" @click="confirmErase = false">{{ $t('Cancel') }}</button>
          <button class="btn danger" :disabled="!!busy" @click="load('erase')">{{ $t('Stop and erase history') }}</button>
        </div></template>
      </PanelDialog>
    </template>
  </section>
</template>

<style scoped>
.ledger, .intro { display: grid; gap: 14px; grid-template-columns: minmax(0,1fr) }
.intro { max-width: 760px; justify-items: start; line-height: 1.5 }
h4 { font: 800 22px/1.2 var(--display) }
.figures { display: flex; gap: 14px 28px; justify-content: space-between; flex-wrap: wrap; border-block: 1px solid var(--line); padding-block: 18px }
.figures strong { display: block; font: 800 clamp(24px, 2vw, 34px)/1.3 var(--display) }
.table-wrap { font-variant-numeric: tabular-nums }
tbody th { position: static; background: none; font-weight: normal; font-size: inherit; color: inherit }
@media (max-width: 720px) {
  .figures { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px }
  .figures strong { overflow-wrap: anywhere }
  thead { position: absolute; clip-path: inset(50%); width: 1px; overflow: hidden }
  tbody, tr { display: block }
  tbody tr { padding: 8px; border-bottom: 1px solid var(--control) }
  tbody :is(td, th) { display: block; height: auto; padding-block: 4px; border: 0 }
  tbody th { font-weight: 700 }
  td[data-label] { display: flex; justify-content: space-between; gap: 8px }
  td[data-label]::before { content: attr(data-label); color: var(--muted); text-align: left; white-space: normal }
}
</style>
