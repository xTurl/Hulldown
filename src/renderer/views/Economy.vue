<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { EconomyQuery, EconomyReport } from '../../shared/types/economy';
import { useRoute, useRouter } from 'vue-router';
import { dayOptions } from '../../shared/utils/periods';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { tr } from '../i18n';
import { date, number, signed } from '../utils/format';
import { TANK_TYPE_LABELS } from '../utils/tankDisplay';
import { color, insights, nullable, percent, rate } from '../components/economy/metrics';
import BalanceHistory from '../components/economy/BalanceHistory.vue';
import BalanceChart from '../components/economy/BalanceChart.vue';
import Vehicles from '../components/economy/Vehicles.vue';
import Expenses from '../components/economy/Expenses.vue';
import WgWallet from '../components/WgWallet.vue';
import Goals from '../components/economy/Goals.vue';
import Bands from '../components/economy/Bands.vue';
import Icon from '../components/Icon.vue';

const router = useRouter(), route = useRoute();
const tabs = { overview: 'Overview', vehicles: 'Vehicles', expenses: 'Expenses', balance: 'Balance', goals: 'Goals' };
const expanded = ref(false);
const active = ref<keyof typeof tabs>('overview');
watch(() => route.fullPath, () => {
  if (route.path !== '/economy') return;
  if (route.query.tab === 'balance' || route.query.tab === 'goals' || route.query.tab === 'overview') active.value = route.query.tab;
}, { immediate: true });
function selectTab(tab: keyof typeof tabs) {
  active.value = tab;
  if (route.query.tab && tab !== route.query.tab) void router.replace('/economy');
}
const periods = [['last', 'Last session'], ...dayOptions, ['all', 'All time']] as const;
const query = ref<EconomyQuery>({ period: 30 });
const selectedName = ref('');
function showEarnings(tankId: number, name: string) {
  selectedName.value = name;
  query.value = { period: 30, tankId };
  selectTab('overview');
}
const report = shallowRef<EconomyReport>();
const error = ref(false);
let request = 0;
const localReport = computed(() => active.value !== 'goals' && active.value !== 'balance');
async function load() {
  const id = ++request;
  if (!localReport.value) return;
  error.value = false;
  try {
    const result = await window.api.getEconomy({ ...query.value });
    if (id === request) report.value = result;
  } catch {
    if (id === request) error.value = true;
  }
}
watch([query, localReport], load, { deep: true, immediate: true });
useBattlesInvalidation(load);
const totals = computed(() => report.value?.totals);
const tips = computed(() => report.value ? insights(report.value) : []);
const vehicles = computed(() => [...report.value?.vehicles ?? []].sort((a,b) => a.name.localeCompare(b.name)));
const vehicleOptions = computed(() => new Map(vehicles.value.map(v => [v.tankId ?? v.key, v.name])));
const vehicleFilter = computed({
  get: () => query.value.tankId ?? query.value.tankKey,
  set(value: number | string | undefined) {
    selectedName.value = value == null ? '' : vehicleOptions.value.get(value) ?? '';
    query.value.tankId = typeof value === 'number' ? value : undefined;
    query.value.tankKey = typeof value === 'string' ? value : undefined;
  },
});
const filtered = computed(() => query.value.tier != null || query.value.type || vehicleFilter.value != null || query.value.premium != null);
const canReset = computed(() => filtered.value || query.value.period !== 'all');
const days = computed(() => report.value?.days.toReversed() ?? []);
const charts = { tiers: 'Profit by tier', damage: 'Profit by damage', distribution: 'Battle results by net credits' };
const chart = ref<keyof typeof charts>('tiers');
const dayLink = (day: string, tank = query.value.tankKey) => ({
  path: '/', query: { period: String(query.value.period), tank, day, reports: '1' },
});
const names = computed(() => {
  const labels = new Map(vehicles.value.map(v => [v.key, v.name]));
  for (const t of report.value?.tanks ?? []) {
    t.reportGroups?.forEach(({ key }, i) => labels.set(key, t.name + ' · ' + tr('Report group {0}', i + 1)));
  }
  return labels;
});
function openTank(event: Event, day: string) {
  const select = event.target as HTMLSelectElement;
  if (select.value) void router.push(dayLink(day, select.value));
  select.selectedIndex = 0;
}
const dayLabel = (day: string) => date.format(new Date(day + 'T12:00:00'));
</script>

<template>
  <div class="page economy">
    <div class="page-head">
      <h2>{{ $t('Economy') }}</h2>
      <div class="tabs" :aria-label="$t('Economy')">
        <button v-for="(label, key) in tabs" :key="key" :aria-pressed="active === key" @click="selectTab(key)">{{ $t(label) }}</button>
      </div>
    </div>
    <WgWallet @report="showEarnings" v-if="active === 'overview' || active === 'goals'" />
    <BalanceHistory v-if="active === 'balance'" />
    <Goals v-else-if="active === 'goals'" />
    <template v-else>
      <div class="spread filters">
        <button class="btn toggle" :aria-expanded="expanded" @click="expanded = !expanded">
          {{ $t('Filters') }} <span v-if="filtered">({{ Object.values(query).filter(v => v != null).length - 1 }})</span><Icon name="down" />
        </button>
        <div class="tools" :class="{ expanded }">
          <select class="field" v-model="vehicleFilter" :aria-label="$t('Vehicle')">
            <option :value="undefined">{{ $t('All vehicles') }}</option>
            <option v-if="vehicleFilter != null && !vehicleOptions.has(vehicleFilter)" :value="vehicleFilter">{{ selectedName }}</option>
            <option v-for="[value, name] in vehicleOptions" :key="value" :value="value">{{ name }}</option>
          </select>
          <select class="field" v-model="query.tier" :aria-label="$t('Tier')">
            <option :value="undefined">{{ $t('All tiers') }}</option>
            <option v-for="n in 11" :key="n" :value="n">{{ $t('Tier') }} {{ n }}</option>
          </select>
          <select class="field" v-model="query.type" :aria-label="$t('Vehicle class')">
            <option :value="undefined">{{ $t('All classes') }}</option>
            <option v-for="(label, key) in TANK_TYPE_LABELS" :key="key" :value="key">{{ $t(label) }}</option>
          </select>
          <select class="field" v-model="query.premium" :aria-label="$t('Vehicle category')">
            <option :value="undefined">{{ $t('All categories') }}</option>
            <option :value="true">{{ $t('Premium') }}</option>
            <option :value="false">{{ $t('Standard') }}</option>
          </select>
          <button v-if="filtered" class="action" @click="query = { period: query.period }">{{ $t('Clear filters ×') }}</button>
        </div>
        <select class="field period" v-model="query.period" :aria-label="$t('Time range')">
          <option v-for="[key, label] in periods" :key="key" :value="key">{{ $t(label) }}</option>
        </select>
      </div>
      <div v-if="error" class="error-line spread" role="alert">
        {{ $t('Could not load the economy report.') }} <button class="btn" @click="load">{{ $t('Retry') }}</button>
      </div>
      <div v-else-if="!report" class="blank" role="status">{{ $t('Loading…') }}</div>
      <div v-else-if="!totals" class="blank">
        <h3>{{ $t('No matching full reports') }}</h3>
        <p>{{ $t(canReset ? 'Choose another period or check that you have full Random Battle reports.' : 'Full Random Battle reports are needed to calculate earnings and expenses.') }}</p>
        <p v-if="filtered">{{ $t('Tier, class and category filters need cached vehicle data.') }}</p>
        <button v-if="canReset" class="btn mt-3" @click="query = { period: 'all' }">{{ $t('Show all vehicles and dates') }}</button>
      </div>
      <template v-else>
        <section class="summary">
          <div class="balance">
            <span class="eyebrow">{{ $t('Net credits') }}</span>
            <strong :class="color(totals.net)">{{ signed(totals.net) }}</strong>
            <p v-if="report.previous" class="note">
              {{ $t('Previous period') }} <b>{{ signed(report.previous.net) }}</b>
              · <span :class="color(totals.net - report.previous.net)">{{ signed(totals.net - report.previous.net) }}</span>
            </p>
          </div>
          <div><span class="metric-label">{{ $t('Gross') }}</span><strong>{{ number(totals.gross) }}</strong></div>
          <div><span class="metric-label">{{ $t('Expenses') }}</span><strong>{{ number(totals.gross - totals.net) }}</strong></div>
          <div><span class="metric-label">{{ $t('Net / battle') }}</span><strong>{{ signed(totals.average) }}</strong></div>
          <div><span class="metric-label">{{ $t('Net / hour') }}</span><strong>{{ nullable(totals.hourly) }}</strong></div>
          <div><span class="metric-label">{{ $t('Profitable') }}</span><strong>{{ percent(rate(totals)) }}</strong></div>
        </section>
        <div class="spread note coverage">
          <span>{{ $t('Random battles · Full reports only · Local dates') }} · <b>{{ number(totals.battles) }} {{ $noun(totals.battles, 'full report') }}</b></span>
          <span>{{ $t('Hourly rate uses battle duration · {0} of {1} reports', number(totals.timed), number(totals.battles)) }}</span>
          <span v-if="report.tanks.some(t => t.reportGroups)">{{ $t('Some vehicles have multiple names in replay files. Their results are combined here. Open each report group to see its battles.') }}</span>
        </div>
        <template v-if="active === 'overview'">
          <div class="split">
            <section class="panel history"><BalanceChart :days="report.days" :timeline="report.timeline" /></section>
            <aside class="tips">
              <h3 class="section-title"><Icon name="coach" /> {{ $t('Economy tips') }}</h3>
              <p v-for="tip in tips" :key="tip">{{ tip }}</p>
              <button class="action" @click="selectTab('vehicles')">{{ $t('Compare vehicles') }} <Icon name="next" /></button>
            </aside>
          </div>
          <section v-if="report.premiumComparison" class="premium panel">
            <div class="spread">
              <h3 class="section-title">{{ $t('Premium credit bonus') }}</h3>
              <span class="note">{{ $t('Eligible replays · {0} of {1} reports', number(report.premiumComparison.battles), number(totals.battles)) }}</span>
            </div>
            <div class="records">
              <div><span>{{ $t('Net with the 50% bonus') }}</span><b>{{ signed(report.premiumComparison.withBonus) }}</b></div>
              <div><span>{{ $t('Net without the bonus') }}</span><b>{{ signed(report.premiumComparison.withoutBonus) }}</b></div>
              <div><span>{{ $t('Difference') }}</span><b class="positive">{{ signed(report.premiumComparison.withBonus - report.premiumComparison.withoutBonus) }}</b></div>
              <div><span>{{ $t('Battles with the bonus applied') }}</span><b>{{ number(report.premiumComparison.applied) }} / {{ number(report.premiumComparison.battles) }}</b></div>
            </div>
            <p class="note">{{ $t('Simulation for the same battles. Only the 50% bonus on base credits changes. Costs and other rewards stay fixed.') }}</p>
          </section>
          <div class="records">
            <div><span>{{ $t('Best battle') }}</span><b :class="color(totals.best)">{{ signed(totals.best) }}</b></div>
            <div><span>{{ $t('Worst battle') }}</span><b :class="color(totals.worst)">{{ signed(totals.worst) }}</b></div>
            <div><span>{{ $t('Median') }}</span><b>{{ signed(totals.median) }}</b></div>
            <div><span>{{ $t('Net / win') }}</span><b>{{ nullable(totals.winNet) }}</b></div>
            <div><span>{{ $t('Net / loss') }}</span><b>{{ nullable(totals.lossNet) }}</b></div>
          </div>
          <div class="split daily">
            <section>
              <div class="spread mb-3">
                <h3 class="section-title">{{ $t('Daily battle earnings') }}</h3>
                <span class="note">{{ $t('Select a day to see its battles.') }}</span>
              </div>
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr>
                    <th>{{ $t('Date') }}</th><th>{{ $t('Battles') }}</th><th>{{ $t('Win rate') }}</th>
                    <th>{{ $t('Gross') }}</th><th>{{ $t('Repairs') }}</th><th>{{ $t('Other costs') }}</th>
                    <th>{{ $t('Net / battle') }}</th><th>{{ $t('Net credits') }}</th>
                  </tr></thead>
                  <tbody>
                    <tr v-for="d in days" :key="d.day">
                      <td>
                        <select v-if="d.tankKeys && d.tankKeys.length > 1" class="field" :aria-label="dayLabel(d.day)" @change="openTank($event, d.day)">
                          <option value="">{{ dayLabel(d.day) }}</option>
                          <option v-for="key in d.tankKeys" :key="key" :value="key">{{ names.get(key) }}</option>
                        </select>
                        <router-link v-else class="day" :to="dayLink(d.day, d.tankKeys?.[0])">
                          {{ dayLabel(d.day) }} <Icon name="chev" />
                        </router-link>
                      </td>
                      <td>{{ number(d.battles) }}</td><td>{{ percent(100 * d.wins / d.battles) }}</td>
                      <td>{{ number(d.grossCredits) }}</td><td>{{ number(d.totalRepairs) }}</td>
                      <td>{{ number(d.grossCredits - d.netCredits - d.totalRepairs) }}</td>
                      <td>{{ signed(Math.round(d.netCredits / d.battles)) }}</td>
                      <td :class="color(d.netCredits)"><b>{{ signed(d.netCredits) }}</b></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
            <section class="panel">
              <select class="field w-full mb-3" v-model="chart" :aria-label="$t('Breakdown')">
                <option v-for="(label, key) in charts" :key="key" :value="key">{{ $t(label) }}</option>
              </select>
              <Bands :bands="report[chart]" :group="chart" />
              <p v-if="chart === 'tiers' && report.tiers.some(b => !b.start)" class="note mt-3">{{ $t('A question mark indicates an unknown tier.') }}</p>
            </section>
          </div>
        </template>
        <KeepAlive>
          <Vehicles v-if="active === 'vehicles'" :tanks="report.tanks" :period="query.period" />
        </KeepAlive>
        <Expenses v-if="active === 'expenses'" :totals="totals" :tanks="report.tanks" />
      </template>
    </template>
  </div>
</template>

<style scoped>
.premium { margin-top: 20px }
.premium .records { margin-block: 12px }
.toggle { display: none }
.filters { margin-bottom: 20px }
.filters .tools { gap: 8px }
.filters .field { max-width: 210px }
.period { color: var(--gold) }
.summary, .records { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; border-block: 1px solid var(--line); padding-block: 18px }
.summary strong { display: block; font: 800 clamp(24px, 2.2vw, 36px)/1.2 var(--display) }
.balance strong { font-size: clamp(38px, 4vw, 62px) }
.balance { padding-right: 3%; border-right: 1px solid var(--line) }
.coverage { margin-block: 12px 20px }
.split { display: grid; grid-template-columns: minmax(0, 2.3fr) minmax(300px, 1fr); align-items: start; gap: var(--panel-pad) }
.history { align-self: stretch; display: flex; flex-direction: column }
.split > * { min-width: 0 }
.economy :deep(.panel), .tips { border: 1px solid var(--line); border-radius: var(--radius); background: var(--card); padding: var(--panel-pad) }
.tips { background: var(--gold-bg); border-color: transparent; padding-bottom: 8px; align-self: stretch; display: flex; flex-direction: column; align-items: start }
.tips svg, .tips button, .day { color: var(--gold) }
.tips button { margin-top: auto; padding-left: 0 }
.tips p { font-size: 14px; padding-block: 11px }
.tips p + p { border-top: 1px solid var(--line) }
.records { margin-block: 20px 24px }
.records div { display: flex; gap: 10px; align-items: center }
.records span { color: var(--muted); font-size: 13px }
.day { min-height: 44px; font-weight: 700 }
.day:hover { text-decoration: underline }
.daily td select { width: 144px; padding-left: 8px }
.daily :is(th, td):first-child { position: sticky; left: 0 }
.daily td:first-child { background: var(--card) }
.daily th:first-child { z-index: 3 }
.economy :deep(.table-wrap) { max-height: 58vh; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius) }
@media (max-width: 1100px) {
  .split { grid-template-columns: minmax(0, 1.8fr) minmax(280px, 1fr) }
  .records div { display: grid; gap: 4px }
}
@media (max-width: 1279px) {
  .split.daily { grid-template-columns: minmax(0, 1fr) }
}
@media (max-width: 930px) {
  .split { grid-template-columns: minmax(0, 1fr) }
  .summary { display: grid; grid-template-columns: repeat(3, 1fr) }
  .balance { border: 0 }
  .summary strong { font-size: 24px }
  .balance strong { font-size: 32px }
}
@media (max-width: 690px) {
  .toggle { display: inline-flex }
  .filters .tools:not(.expanded) { display: none }
  .filters .tools { order: 2 }
  .filters .field.period { width: auto; max-width: 56% }
  .filters .tools, .summary, .records { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100% }
  .filters .field { width: 100%; max-width: none; padding-left: 8px; font-size: 12px }
  .filters { gap: 8px }

  .page-head .tabs > * { padding-inline: 4px; font-size: 12px }
  .page-head .tabs { width: 100%; justify-content: space-around }
  .coverage { display: block }
  .coverage span { display: block }
  .balance { grid-column: 1 / -1 }
  .summary strong { font-size: clamp(18px, 5.5vw, 24px) }
  .summary .balance strong { font-size: clamp(30px, 9vw, 42px) }
  .filters .tools { grid-template-columns: repeat(auto-fit, minmax(min(158px, 100%), 1fr)) }
  .filters .field { font-size: 13px }
  .filters .tools .field:first-child { grid-column: 1 / -1 }
}
</style>
