<script setup lang="ts">
import WnxValue from '../components/WnxValue.vue';
import { noun, tr } from '../i18n';
import { uiEvent } from '../diagnostics';
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { usePlayerStore } from '../stores/player';
import type { ReplayMapStat, EconomyDay, SessionSummary, ProgressSnapshot } from '../../shared/types';
import { getWn8Color, getWrColor } from '../../shared/utils/wn8';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { dayOptions } from '../../shared/utils/periods';
import { DAY, MINUTE } from '../../shared/utils/time';
import { fixed, wnxDescription, clock, date, number, signed } from '../utils/format';
import TrendBars, { type TrendBar } from '../components/TrendBars.vue';
import CareerTrend from '../components/CareerTrend.vue';
import Icon from '../components/Icon.vue';
import { barScale, economyTotals, ratedBattles, wnxCaption } from '../components/trend-values';

const router = useRouter(),
  player = usePlayerStore();
const tabs = { sessions: 'Sessions', economy: 'Economy', maps: 'Maps', career: 'Career' };
type Tab = keyof typeof tabs;
const active = ref<Tab>('sessions');
const ranges = [...dayOptions, [0, 'All time']] as const;
const days = ref(30);
const sessionLimit = ref(30);
const sessions = ref<SessionSummary[]>([]);
const economy = ref<EconomyDay[]>([]);
const maps = ref<ReplayMapStat[]>([]);
const progress = ref<ProgressSnapshot[]>([]);
const recent = ref<Awaited<ReturnType<Window['api']['getRecentStats']>> | null>(null);
const focus = ref<string>();
const error = ref('');
const loading = ref(false);
let request = 0;

async function load(clear = false) {
  const id = ++request;
  loading.value = true;
  error.value = '';
  if (clear) {
    focus.value = undefined;
    sessions.value = [];
    maps.value = [];
    economy.value = [];
    progress.value = [];
    recent.value = null;
  }
  try {
    if (active.value === 'sessions') {
      const result = await window.api.getSessions(sessionLimit.value);
      if (id === request) sessions.value = result;
    } else if (active.value === 'economy') {
      const result = await window.api.getEconomy(days.value);
      if (id === request) economy.value = result;
    } else if (active.value === 'maps') {
      const result = await window.api.getMapStats(days.value * DAY);
      if (id === request) maps.value = result;
    } else {
      const [result, ratings] = await Promise.all([
        window.api.getProgress(),
        window.api.getRecentStats(1000).catch(() => null),
      ]);
      if (id === request) {
        progress.value = result;
        recent.value = ratings;
      }
    }
  } catch (e) {
    if (id === request) error.value = e instanceof Error ? e.message : 'Could not load trends.';
  } finally {
    if (id === request) {
      loading.value = false;
      const count = currentData.value.length;
      uiEvent('trend-view', error.value ? 'error' : count ? 'ok' : 'empty', {
        count, full: active.value === 'maps' || active.value === 'economy',
      });
    } else uiEvent('trend-view', 'cancel');
  }
}
watch([active, days, sessionLimit], () => load(true));
useBattlesInvalidation(load);
onMounted(() => load());

const currentData = computed(
  () =>
    ({
      sessions: sessions.value,
      economy: economy.value,
      maps: maps.value,
      career: progress.value,
    })[active.value],
);
const localDate = (day: string) => date.format(new Date(day + 'T12:00:00'));
const sessionDate = (s: SessionSummary) => date.format(s.startedAt) + ' · ' + clock.format(s.startedAt);
const sessionLink = (s: SessionSummary) => ({ path: '/', query: { period: 'all', session: String(s.startedAt) } });
const dayLink = (d: EconomyDay) => ({ path: '/', query: { period: 'all', day: d.day, reports: '1' } });
const mapLink = (m: ReplayMapStat) => ({
  path: '/',
  query: { period: String(days.value || 'all'), map: m.mapName, reports: '1' },
});
const money = (n: number) => (n > 0 ? 'positive' : n < 0 ? 'negative' : 'dim');
const record = (r: { wins: number; losses: number; draws: number }) => r.wins + ' / ' + r.losses + ' / ' + r.draws;

function sessionLength(s: SessionSummary) {
  const m = Math.round((s.endedAt - s.startedAt) / MINUTE);
  return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m ? m + 'm' : '—';
}

const sessionMetric = ref<'avgDamage' | 'wn8' | 'wnx' | 'winRate'>('avgDamage');
const sessionOptions = { avgDamage: 'Avg damage', wn8: 'WN8', wnx: 'WNX', winRate: 'Win rate' };
const sessionBars = computed<TrendBar[]>(() =>
  sessions.value
    .slice()
    .reverse()
    .map((s) => {
      const value = s.battles ? (s[sessionMetric.value] ?? null) : null;
      const amount = value == null ? null : Math.round(value * 10) / 10;
      const label = sessionMetric.value === 'wnx' ? wnxCaption(amount, s.wnxEstimated, s.wnxFallback)
        : amount == null ? tr('No data') : number(amount) + (sessionMetric.value === 'winRate' ? '%' : '');
      return {
        id: String(s.startedAt),
        amount,
        date: date.format(s.startedAt),
        label,
        to: sessionLink(s),
        detail: sessionDate(s) + ' · ' +
          (sessionMetric.value === 'wnx' ? ratedBattles(s.wnxRated, s.total)
            : sessionMetric.value === 'wn8' ? ratedBattles(s.rated, s.total) : s.battles + '/' + s.total + tr(' results')),
        partial: s.reports < s.total,
      };
    }),
);
const economyBars = computed<TrendBar[]>(() =>
  economy.value.map((d) => ({
    id: d.day,
    amount: d.netCredits,
    date: localDate(d.day),
    label: signed(d.netCredits),
    to: dayLink(d),
    detail: localDate(d.day) + ' · ' + d.battles + ' ' + noun(d.battles, 'full report'),
  })),
);
const finances = computed(() => economyTotals(economy.value));
const minBattles = ref(1);
const mapColumns = {
  battles: 'Battles',
  winRate: 'Win rate',
  avgDamage: 'Avg damage',
  avgAssist: 'Assist',
  avgKills: 'Kills',
  avgSpotted: 'Spots',
  wnx: 'WNX',
};
type MapSort = keyof typeof mapColumns;
const sort = ref<MapSort>('battles');
const ascending = ref(false);
function sortBy(key: MapSort) {
  ascending.value = key === sort.value && !ascending.value;
  sort.value = key;
}
const filteredMaps = computed(() =>
  maps.value
    .filter((m) => m.battles >= minBattles.value)
    .sort(
      (a, b) =>
        Number(a[sort.value] == null) - Number(b[sort.value] == null) ||
        ((a[sort.value] ?? 0) - (b[sort.value] ?? 0)) * (ascending.value ? 1 : -1) ||
        b.battles - a.battles ||
        a.mapName.localeCompare(b.mapName),
    ),
);
const mapMax = computed(() => barScale(sort.value, filteredMaps.value.map((m) => m[sort.value] ?? 0)));
const mapValue = (m: ReplayMapStat, key: MapSort) =>
  key === 'winRate' ? fixed(m.winRate, 1) + '%' : number(m[key]!);
const career = computed(() => player.playerInfo?.statistics);
const playerWR = computed(() => (career.value?.battles ? (100 * career.value.wins) / career.value.battles : null));
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h2>{{ $t('Trends') }}</h2>
      <div class="tabs" :aria-label="$t('Trends')">
        <button v-for="(label, key) in tabs" :key="key" :aria-pressed="active === key" @click="active = key">
          {{ $t(label) }}
        </button>
      </div>
    </div>

    <div v-if="active === 'sessions'" class="spread">
      <p class="note">{{ $t('Random battles · A gap over 30 minutes between starts opens a new session.') }}</p>
      <select v-model="sessionLimit" class="field" :aria-label="$t('Number of sessions')">
        <option v-for="n in [10, 30, 60, 100]" :key="n" :value="n">{{ $t('Last') }} {{ n }} {{ $t('sessions') }}</option>
      </select>
    </div>
    <div v-else-if="active !== 'career'" class="spread">
      <p class="note">{{ $t('Random battles · Full reports only · Local dates') }}</p>
      <div class="tabs" :aria-label="$t('Time range')">
        <button v-for="[id, label] in ranges" :key="id" :aria-pressed="days === id" @click="days = id">
          {{ $t(label) }}
        </button>
      </div>
    </div>

    <div v-if="error" role="alert" class="spread error-line mt-3">
      {{ $t(error) }}<button class="btn" @click="load()">{{ $t('Retry') }}</button>
    </div>
    <div v-else-if="loading && !currentData.length" class="blank mt-4" role="status">
      {{ $t('Loading…') }}
    </div>
    <section v-else-if="active === 'career'">
      <div v-if="player.error" class="spread error-line">
        {{ $error(player.error) }}<button class="btn" :disabled="player.loading" @click="player.fetchPlayerInfo(true)">{{ $t('Retry') }}</button>
      </div>
      <div v-else-if="!career" class="spread note mb-3">
        <span>{{ player.loading ? $t('Reading WG career data…') : $t('Sync Wargaming to see your current career ratings.') }}</span>
        <button class="btn" :disabled="player.loading" @click="player.fetchPlayerInfo(true)">{{ $t('Sync WG data') }}</button>
      </div>
      <div v-if="career" class="figures">
        <div>
          <span class="metric-label">{{ $t('WG battles') }}</span><strong>{{ number(career.battles) }}</strong>
        </div>
        <div>
          <span class="metric-label">{{ $t('Win rate') }}</span
          ><strong>{{ playerWR != null ? fixed(playerWR, 1) + '%' : '—' }}</strong>
        </div>
        <div>
          <span class="metric-label">WN8</span
          ><strong>{{ player.playerInfo?.wn8 != null ? number(player.playerInfo.wn8) : '—' }}</strong>
          <span v-if="player.playerInfo?.wn8RatedBattles !== career.battles" class="note">{{ ratedBattles(player.playerInfo?.wn8RatedBattles, career.battles) }}</span>
        </div>
        <div :title="$t(wnxDescription)">
          <span class="metric-label">{{ $t('WNX') }}</span
          ><strong><WnxValue :value="player.playerInfo?.wnx" :fallback="player.playerInfo?.wnxFallback" /></strong>
          <span v-if="player.playerInfo?.wnxRatedBattles !== career.battles" class="note">{{ ratedBattles(player.playerInfo?.wnxRatedBattles, career.battles) }}</span>
        </div>
        <div>
          <span class="metric-label">{{ $t('Avg damage') }}</span
          ><strong>{{ career.battles ? number(Math.round(career.damage_dealt / career.battles)) : '—' }}</strong>
        </div>
      </div>
      <div v-if="recent?.battles" class="tools note mb-3">
        <b class="text-fg">{{ $t('Local replays') }} · {{ number(recent.battles) }} {{ $noun(recent.battles, 'battle') }}</b>
        <strong v-if="recent.wn8 != null" class="rating" :style="{ '--rating': getWn8Color(recent.wn8) }">
          {{ number(recent.wn8) }} WN8 <template v-if="recent.rated !== recent.battles">· {{ ratedBattles(recent.rated, recent.battles) }}</template>
        </strong>
        <strong><WnxValue :value="recent.wnx" :fallback="recent.wnxFallback" :estimated="recent.wnxEstimated" /> WNX
          <template v-if="recent.wnxRated !== recent.battles">· {{ ratedBattles(recent.wnxRated, recent.battles) }}</template>
        </strong>
        <span
          >{{ $t('Up to 1,000 recent Random Battle results, including individual counter estimates.') }}</span
        >
      </div>
      <CareerTrend :snapshots="progress" />
    </section>
    <div v-else-if="!currentData.length" class="blank mt-4">
      <h3>{{ active === 'sessions' ? $t('No sessions yet') : $t('No full battle reports in this range') }}</h3>
      <button v-if="active !== 'sessions' && days" class="btn" @click="days = 0">{{ $t('Show all time') }}</button>
      <router-link v-else class="btn" to="/settings">{{ $t('Check replay folder') }}</router-link>
    </div>
    <section v-else-if="active === 'sessions'">
      <div class="trend">
        <div class="spread">
          <h3 class="section-title">{{ $t('Results by session') }}</h3>
          <div class="tabs segmented" :aria-label="$t('Session metric')">
            <button
              v-for="(label, key) in sessionOptions"
              :key="key"
              :aria-pressed="sessionMetric === key"
              @click="sessionMetric = key"
            >
              {{ $t(label) }}
            </button>
          </div>
        </div>
        <TrendBars v-model="focus" :bars="sessionBars" :metric="$t(sessionOptions[sessionMetric])" :ceiling="sessionMetric === 'winRate' ? 100 : undefined" />
      </div>
      <p class="note mb-2">
        {{ $t('Select a bar or row to review all starts. Stripes mark missing reports. Credits use full reports only.') }}
        <template v-if="sessions.some(s => s.wnxEstimated)"> ≈ {{ $t('This WNX includes results estimated from counters.') }}</template>
        <template v-if="sessions.some(s => s.wnxFallback)"> * {{ $t('Tomato.gg fallback') }}</template>
      </p>
      <div class="overflow-x-auto">
        <table class="data-table linked">
          <thead>
            <tr>
              <th>{{ $t('Session start') }}</th>
              <th>{{ $t('Time') }}</th>
              <th :title="$t('Known results / all random battles')">{{ $t('Results') }}</th>
              <th :title="$t('Wins / losses / draws')">{{ $t('W / L / D') }}</th>
              <th>{{ $t('Win rate') }}</th>
              <th>{{ $t('Avg damage') }}</th>
              <th>WN8</th>
              <th :title="$t(wnxDescription)">{{ $t('WNX') }}</th>
              <th>{{ $t('Net credits') }}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="s in sessions"
              :key="s.startedAt"
              :class="{ related: (focus ?? sessionBars.at(-1)?.id) === String(s.startedAt) }"
              @mouseenter="focus = String(s.startedAt)"
              @mouseleave="focus = undefined"
              @click="router.push(sessionLink(s))"
            >
              <td>
                <router-link :to="sessionLink(s)" @click.stop>{{ sessionDate(s) }}</router-link>
              </td>
              <td>{{ sessionLength(s) }}</td>
              <td
                :title="
                  s.reports +
                  $t(' full reports, ') +
                  (s.battles - s.reports) +
                  $t(' reconstructed, ') +
                  (s.total - s.battles) +
                  $t(' pending')
                "
              >
                {{ s.battles }} / {{ s.total }}
              </td>
              <td>{{ s.battles ? record(s) : '—' }}</td>
              <td>{{ s.battles ? fixed(s.winRate, 1) + '%' : '—' }}</td>
              <td>{{ s.battles ? number(s.avgDamage) : '—' }}</td>
              <td :title="ratedBattles(s.rated, s.total)">
                <span v-if="s.wn8 != null" class="rating" :style="{ '--rating': getWn8Color(s.wn8) }">{{
                  number(s.wn8)
                }}</span
                ><span v-else>—</span>
                <small v-if="s.rated !== s.battles" class="block dim">{{ ratedBattles(s.rated, s.total) }}</small>
              </td>
              <td :title="ratedBattles(s.wnxRated, s.total)">
                <WnxValue :value="s.wnx" :fallback="s.wnxFallback" :estimated="s.wnxEstimated" />
                <small v-if="s.wnxRated !== s.battles" class="block dim">{{ ratedBattles(s.wnxRated, s.total) }}</small>
              </td>
              <td :class="s.reports ? money(s.netCredits) : 'dim'" :title="s.reports + $t(' full reports')">
                {{ s.reports ? signed(s.netCredits) : '—' }}
                <small v-if="s.reports && s.reports !== s.battles" class="block dim">
                  {{ s.reports }} {{ $noun(s.reports, 'full report') }}
                </small>
              </td>
              <td><Icon name="chev" /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <section v-else-if="active === 'economy'">
      <div class="figures">
        <div>
          <span class="metric-label">{{ $t('Gross') }}</span><strong>{{ number(finances.grossCredits) }}</strong>
        </div>
        <div>
          <span class="metric-label">{{ $t('Repairs') }}</span><strong>{{ number(finances.totalRepairs) }}</strong>
        </div>
        <div>
          <span class="metric-label">{{ $t('Other costs') }}</span><strong>{{ number(finances.otherCosts) }}</strong>
        </div>
        <div>
          <span class="metric-label">{{ $t('Net credits') }}</span
          ><strong :class="money(finances.netCredits)">{{ signed(finances.netCredits) }}</strong>
          <span class="note">{{ finances.battles }} {{ $noun(finances.battles, 'full report') }}</span>
        </div>
        <div>
          <span class="metric-label">{{ $t('Per battle') }}</span
          ><strong>{{ signed(Math.round(finances.netCredits / finances.battles)) }}</strong>
        </div>
      </div>
      <div class="trend">
        <div class="spread">
          <h3 class="section-title">{{ $t('Net credits by active day') }}</h3>
          <span class="note">{{ $t('Select a day to see its battles.') }}</span>
        </div>
        <TrendBars v-if="economy.length > 1" v-model="focus" :bars="economyBars" :metric="$t('Net credits')" signed />
      </div>
      <div class="overflow-x-auto">
        <table class="data-table linked">
          <thead>
            <tr>
              <th>{{ $t('Date') }}</th>
              <th>{{ $t('Reports') }}</th>
              <th>{{ $t('Win rate') }}</th>
              <th>{{ $t('Gross') }}</th>
              <th>{{ $t('Repairs') }}</th>
              <th>{{ $t('Other costs') }}</th>
              <th>{{ $t('Per battle') }}</th>
              <th>{{ $t('Net credits') }}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="d in economy.slice().reverse()"
              :key="d.day"
              :class="{ related: (focus ?? economyBars.at(-1)?.id) === d.day }"
              @mouseenter="focus = d.day"
              @mouseleave="focus = undefined"
              @click="router.push(dayLink(d))"
            >
              <td>
                <router-link :to="dayLink(d)" @click.stop>{{ localDate(d.day) }}</router-link>
              </td>
              <td>{{ number(d.battles) }}</td>
              <td>{{ fixed(((100 * d.wins) / d.battles), 1) }}%</td>
              <td>{{ number(d.grossCredits) }}</td>
              <td>{{ number(d.totalRepairs) }}</td>
              <td>{{ number(d.grossCredits - d.totalRepairs - d.netCredits) }}</td>
              <td>{{ signed(Math.round(d.netCredits / d.battles)) }}</td>
              <td :class="money(d.netCredits)">{{ signed(d.netCredits) }}</td>
              <td><Icon name="chev" /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <section v-else>
      <div class="spread my-3">
        <h3 class="section-title">{{ $t('Maps') }} · {{ filteredMaps.length }} <template v-if="filteredMaps.length !== maps.length">{{ $t('of') }} {{ maps.length }}</template></h3>
        <label class="tools note"
          >{{ $t('Minimum battles') }}
          <select v-model="minBattles" class="field">
            <option v-for="n in [1, 3, 5, 10, 20, 50]" :key="n" :value="n">{{ n }}</option>
          </select>
        </label>
      </div>
      <div v-if="!filteredMaps.length" class="blank">
        <h3>{{ $t('No map meets this minimum') }}</h3>
        <button class="btn" @click="minBattles = 1">{{ $t('Show every map') }}</button>
      </div>
      <template v-else>
        <p class="note mb-3">
          {{ sort === 'winRate'
            ? $t('Win rate bars use a fixed scale from 0 to 100%.')
            : $t('Bars compare “{0}” with the highest visible value.', $t(mapColumns[sort])) }}
          {{ $t('Select a map to review its battles.') }}
        </p>
        <div class="overflow-x-auto">
          <table class="data-table linked">
            <thead>
              <tr>
                <th>{{ $t('Map') }}</th>
                <th :title="$t('Wins / losses / draws')">{{ $t('W / L / D') }}</th>
                <th
                  v-for="(label, key) in mapColumns"
                  :key="key"
                  :aria-sort="sort === key ? (ascending ? 'ascending' : 'descending') : 'none'"
                >
                  <button @click="sortBy(key)">
                    {{ $t(label) }}{{ sort === key ? (ascending ? ' ↑' : ' ↓') : '' }}
                  </button>
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in filteredMaps" :key="m.mapName" @click="router.push(mapLink(m))">
                <td>
                  <router-link :to="mapLink(m)" @click.stop>{{
                    normalizeMapName(m.mapName) || $t('Unknown map')
                  }}</router-link>
                  <span v-if="m[sort] != null" class="meter"><i :style="{ width: ((m[sort] ?? 0) / mapMax) * 100 + '%' }" /></span>
                </td>
                <td>{{ record(m) }}</td>
                <td
                  v-for="(_, key) in mapColumns"
                  :key="key"
                  :class="{ rating: key === 'winRate', 'font-bold': key === sort }"
                  :style="{ '--rating': getWrColor(m.winRate) }"
                >
                  <span v-if="key === 'wnx'" :title="ratedBattles(m.wnxRated, m.battles)">
                    <WnxValue :value="m.wnx" :fallback="m.wnxFallback" />
                    <small v-if="m.wnxRated !== m.battles" class="block dim">{{ ratedBattles(m.wnxRated, m.battles) }}</small>
                  </span>
                  <template v-else>{{ mapValue(m, key) }}</template>
                </td>
                <td><Icon name="chev" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.trend, .overflow-x-auto {
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background: var(--card);
}
.trend {
  padding: 14px var(--panel-pad);
  margin: 14px 0;
}
.linked tr.related td:first-child {
  box-shadow: inset 3px 0 var(--gold);
}
.linked tr.related td:first-child a { color: var(--gold); }

.figures {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 16px 0;
  margin: 6px 0 14px;
  border-block: 1px solid var(--line);
}
.figures strong {
  display: block;
  font: 800 clamp(23px, 2.1vw, 36px)/1.15 var(--display);
}
.linked tbody tr {
  cursor: pointer;
}
.linked td:first-child a {
  font-weight: bold;
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  min-width: 24px;
}
.linked tr:is(:hover, :focus-within) a,
.linked svg {
  color: var(--gold);
}
.linked svg {
  margin-left: auto;
}
.meter {
  display: block;
  width: 100%;
  height: 4px;
  margin-top: 3px;
  background: var(--line);
}
.meter i {
  display: block;
  height: 100%;
  background: var(--gold);
}
@media (max-height: 650px) {
  .figures {
    padding: 9px 0;
    margin: 3px 0 10px;
  }
}
</style>
