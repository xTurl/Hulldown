<script setup lang="ts">
import TankThumbnail from './TankThumbnail.vue';
import TankTier from './TankTier.vue';
import TankLabel from './TankLabel.vue';
import { computed, onDeactivated, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useWgAccount } from '../stores/wgAccount';
import { useCreditGoals } from '../stores/creditGoals';
import { premiumStatus } from '../utils/wallet';
import { usePersonalReserves } from '../composables/usePersonalReserves';
import { color } from './economy/metrics';
import { clock, date, number, signed } from '../utils/format';
import Icon from './Icon.vue';
import WgDiscover from './WgDiscover.vue';
import PanelDialog from './PanelDialog.vue';

const emit = defineEmits<{ report: [tankId: number, name: string] }>();
const wg = useWgAccount();
const goals = useCreditGoals();
const view = ref<'Garage' | 'Personal reserves'>();
const search = ref('');
function close() { view.value = undefined; search.value = ''; }
onDeactivated(close);
const route = useRoute(), router = useRouter();
watch(() => route.fullPath, () => {
  if (route.path !== '/economy' || !wg.data) return;
  const panel = route.query.panel;
  if (panel === 'garage' && wg.data.garage) view.value = 'Garage';
  else if (panel === 'reserves' && wg.data.reserves) view.value = 'Personal reserves';
  else return;
  // Consume the shortcut once so a later visit or sync cannot reopen the dialog.
  void router.replace({ path: '/economy', query: { tab: 'overview' } });
}, { immediate: true });
const resources = { credits: 'Credits', gold: 'Gold', bonds: 'Bonds', freeXp: 'Free XP' };
function report(tank: { tankId: number | null; name: string }) {
  if (!tank.tankId) return;
  close();
  emit('report', tank.tankId, tank.name);
}
const best = computed(() => goals.garage && goals.earners[0]);
const matches = computed(() => goals.garage?.filter(t => t.name.toLowerCase().includes(search.value.trim().toLowerCase())));
const results = computed(() => matches.value?.flatMap(t => t.result ? [{ ...t.result, name: t.name }] : []));
const withoutReports = computed(() => matches.value?.filter(t => !t.result));
const reserves = usePersonalReserves();
const bonus = computed(() => reserves.value?.find(r => r.credits));
const total = computed(() => reserves.value?.reduce((sum, r) => sum + r.count, 0));
const states = { ACTIVE: 'Active', INACTIVE: 'Available in game', USED: 'Used' };
</script>

<template>
  <section v-if="wg.data" class="wg-wallet">
    <div class="spread">
      <h3 class="eyebrow"><Icon name="coins" /> {{ $t('WG wallet') }}</h3>
      <div class="tools">
        <span class="note">{{ $t('Last sync') }} {{ date.format(wg.data.syncedAt) }} · {{ clock.format(wg.data.syncedAt) }}</span>
        <button class="action" :disabled="!!wg.busy" @click="wg.run('sync')">
          <Icon name="scan" /> {{ $t(wg.busy ? 'Syncing…' : 'Refresh') }}
        </button>
      </div>
    </div>
    <div class="figures">
      <div v-for="(label, key) in resources" :key="key">
        <span class="metric-label">{{ $t(label) }}</span>
        <b>{{ wg.data[key] == null ? '—' : number(wg.data[key]) }}</b>
      </div>
      <button class="action" :disabled="!goals.garage" @click="view = 'Garage'">
        <Icon name="tanks" />{{ $t('Garage') }} · {{ goals.garage?.length ?? '—' }}<Icon name="chev" />
      </button>
      <button class="action" :disabled="!reserves" @click="view = 'Personal reserves'">
        <Icon name="trends" />{{ $t('Personal reserves') }} · {{ total ?? '—' }}<Icon name="chev" />
      </button>
    </div>
    <div v-if="best || bonus" class="session-plan">
      <button v-if="best" @click="report(best)">
        <span>
          <span class="metric-label">{{ $t('Highest average profit per battle') }} · {{ $t('30 days') }}</span>
          <strong><TankLabel :image-key="best.key" :tank-id="best.tankId" :name="best.name" />
            <b class="positive">{{ $t('{0} net per battle', signed(Math.round(best.net / best.battles))) }}</b></strong>
          <span class="note">{{ number(best.battles) }} {{ $noun(best.battles, 'battle') }} · {{ $t('Minimum 5 full Random Battle reports') }}</span>
        </span>
        <Icon name="chev" />
      </button>
      <button v-if="bonus" @click="view = 'Personal reserves'">
        <span>
          <span class="metric-label">{{ $t('Credit reserve') }} · {{ $t(states[bonus.state]) }}</span>
          <strong>{{ bonus.label }}</strong>
          <span v-if="goals.reservePicks.length" class="note">
            {{ $t('Best hourly rate · {0} · {1} net', goals.reservePicks[0].name, signed(goals.reservePicks[0].hourly)) }}
          </span>
          <span class="note" v-if="bonus.state === 'ACTIVE' && bonus.expires">{{ $t('Expires') }} {{ clock.format(bonus.expires) }}</span>
          <span class="note" v-else-if="bonus.state !== 'ACTIVE'">{{ $t('Activate in WoT before battle · {0} in stock', number(bonus.count)) }}</span>
        </span>
        <Icon name="chev" />
      </button>
    </div>
    <div class="spread">
      <p class="note">{{ premiumStatus(wg.data, goals.premiumBattleAt) }}</p>
      <div class="tools">
        <WgDiscover />
        <router-link class="action" to="/settings?section=wg">{{ $t('Wargaming account') }} <Icon name="next" /></router-link>
      </div>
    </div>
    <p v-if="wg.message" class="negative" role="status">{{ $t(wg.message) }}</p>
    <p v-if="!goals.garage || !reserves" class="note">{{ $t('WG did not return all details. Missing values are shown as a dash.') }}</p>
    <PanelDialog v-if="view" :title="$t(view)" @close="close">
      <template v-if="view === 'Garage'">
        <input v-model="search" class="field w-full" type="search" :placeholder="$t('Search tanks')" :aria-label="$t('Search tanks')" />
        <p v-if="!matches?.length" class="note mt-3">{{ $t(search ? 'No matching vehicles.' : 'No named vehicles available.') }}</p>
        <template v-if="results?.length">
          <p class="note mt-3">{{ $t('Net credits after costs · Last 30 days') }}</p>
          <div class="garage-row headings" aria-hidden="true">
            <span>{{ $t('Vehicle') }}</span>
            <span class="count">{{ $t('Battles') }}</span>
            <span>{{ $t('Avg. per battle') }}</span>
            <span>{{ $t('30-day total') }}</span>
          </div>
          <ul class="garage">
            <li v-for="tank in results" :key="tank.key">
              <button class="garage-row" @click="report(tank)">
                <strong class="vehicle">
              <TankThumbnail :image-key="tank.key" :tank-id="tank.tankId" />
              <TankTier :image-key="tank.key" :tank-id="tank.tankId" /> {{ tank.name }}
            </strong>
                <span class="note count">{{ number(tank.battles) }} <span class="unit">{{ $noun(tank.battles, 'battle') }}</span></span>
                <span class="note"><span class="sr-only">{{ $t('Avg. per battle') }} </span>{{ signed(Math.round(tank.net / tank.battles)) }}</span>
                <b :class="color(tank.net)"><span class="sr-only">{{ $t('30-day total') }} </span>{{ signed(tank.net) }}</b>
                <Icon name="chev" />
              </button>
            </li>
          </ul>
        </template>
        <template v-if="withoutReports?.length">
          <p class="metric-label mt-4">{{ $t('No full reports in the last 30 days') }}</p>
          <ul class="garage">
            <li v-for="tank in withoutReports" :key="tank.id">
              <strong class="vehicle"><TankThumbnail :tank-id="tank.id" /><TankTier :tank-id="tank.id" /> {{ tank.name }}</strong>
            </li>
          </ul>
        </template>
      </template>
      <template v-else>
        <section v-if="bonus && goals.reservePicks.length" class="reserve-picks">
          <h4 class="eyebrow">{{ $t('Vehicles for a credit reserve') }}</h4>
          <button v-for="tank in goals.reservePicks" :key="tank.key" class="action" @click="report(tank)">
            <strong class="vehicle">
              <TankThumbnail :image-key="tank.key" :tank-id="tank.tankId" />
              <TankTier :image-key="tank.key" :tank-id="tank.tankId" /> {{ tank.name }}
            </strong>
            <span class="note">{{ number(tank.timed) }} {{ $noun(tank.timed, 'battle') }}</span>
            <b class="positive">{{ $t('{0} net per hour', signed(tank.hourly)) }}</b>
            <Icon name="chev" />
          </button>
          <p class="note">{{ $t('Garage vehicles with at least 5 timed battles in 30 days. Historical rates may include reserves. No extra bonus is added.') }}</p>
        </section>
        <p v-if="!reserves?.length" class="note">{{ $t('No named reserves available.') }}</p>
        <div v-for="item in reserves" :key="item.id" class="reserve">
          <div>
            <strong>{{ item.label }}</strong>
            <p class="note" :class="{ positive: item.state === 'ACTIVE' }">
              {{ $t(states[item.state]) }}<template v-if="item.expires"> · {{ $t('Expires') }} {{ date.format(item.expires) }} {{ clock.format(item.expires) }}</template>
            </p>
          </div>
          <b>×{{ number(item.count) }}</b>
        </div>
      </template>
      <p class="note mt-3">{{ $t('Items without a name are excluded from lists and counts.') }}</p>
    </PanelDialog>
  </section>
  <div v-else-if="wg.message && wg.state.issue !== 'unavailable'" class="spread mb-3">
    <span class="note">{{ $t(wg.message) }}</span>
    <router-link class="action" to="/settings?section=wg">{{ $t('Wargaming account') }}</router-link>
  </div>
</template>

<style scoped>
.reserve-picks { margin-bottom: 16px; padding-bottom: 16px; border-bottom: 1px solid var(--line) }
.reserve-picks button { width: 100%; text-align: left; flex-wrap: wrap; padding-inline: 0; color: var(--gold) }
.reserve-picks b { margin-left: auto }
.wg-wallet { border-block: 1px solid var(--line); padding-block: 4px; margin-bottom: 18px }
.figures { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)) auto auto; align-items: center; gap: 12px; margin-block: 8px }
.figures b { display: block; font: 800 clamp(22px,2vw,32px)/1.2 var(--display); overflow-wrap: anywhere }
.figures button { background: var(--card); border: 1px solid var(--line); min-height: 46px; justify-content: center; color: var(--gold); white-space: normal }
.figures button:hover { background: var(--card-hover) }
.session-plan { display: flex; flex-wrap: wrap; gap: 1px; border-radius: var(--radius); overflow: hidden; background: var(--line); margin-top: 14px }
.session-plan button {
  display: flex; justify-content: space-between; align-items: center; gap: 10px; text-align: left; min-height: 44px;
  flex: 1 1 365px; background: var(--card); padding: 12px 16px; min-width: 0;
}
.session-plan button:hover, .garage button:hover { background: var(--card-hover) }
.session-plan button:focus-visible { outline-offset: -3px }
.session-plan strong { display: block; margin-block: 4px; font-size: 15px; overflow-wrap: anywhere }
.session-plan .note { display: block }
.session-plan b { display: inline-block; margin-inline-start: 6px }
.session-plan svg, .garage svg { color: var(--gold); flex-shrink: 0 }
.garage li { border-bottom: 1px solid var(--line); overflow-wrap: anywhere }
.vehicle { display: flex; gap: 6px; align-items: center; min-height: 42px; }
@media (max-width: 510px) { .garage-row .thumbnail { display: none; } }
.garage-row, .garage button.garage-row {
  display: grid; grid-template-columns: minmax(0, 1fr) 44px 120px 112px 16px;
  align-items: center; gap: 8px; width: 100%; text-align: right; font-variant-numeric: tabular-nums;
}
.garage-row > :first-child { text-align: left }
.garage button.garage-row { min-height: 46px; padding-block: 6px }
.headings { color: var(--muted); font-size: 12px; font-weight: 700; padding-block: 12px 8px; border-bottom: 1px solid var(--control) }
.headings > :last-child { color: var(--fg) }
@media (min-width: 541px) {
  .garage .unit { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%) }
}
@media (max-width: 540px) {
  .garage-row, .garage button.garage-row { grid-template-columns: minmax(0, 1fr) max(23%, 70px) max(29%, 92px) 14px; gap: 0 5px }
  .headings .count { display: none }
  .garage .count { grid-area: 2 / 1; text-align: left }
  .garage-row > :nth-child(n+3) { grid-row: span 2 }
  .session-plan b { margin: 0; display: block }
}
@media (max-width: 380px) {
  .garage-row, .garage button.garage-row { grid-template-columns: minmax(0, 1fr) 62px 84px }
  .garage-row svg { display: none }
  .garage-row b, .garage-row .note { font-size: 12px }
}
.reserve { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 12px; padding-block: 12px; border-bottom: 1px solid var(--line) }
.reserve b { color: var(--gold); font: 800 24px var(--display) }
@media (max-width: 1120px) {
  .figures { grid-template-columns: repeat(4, minmax(0, 1fr)) }
  .figures button { grid-column: span 2 }
}
@media (max-width: 620px) {
  .figures { grid-template-columns: repeat(2, minmax(0, 1fr)) }
}
</style>
