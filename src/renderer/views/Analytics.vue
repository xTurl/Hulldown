<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { usePlayerStore } from '../stores/player';
import type { ReplayMapStat, EconomyDay, SessionSummary, ProgressSnapshot } from '../../shared/types';
import { getWn8Color, getWrColor } from '../../shared/utils/wn8';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { DAY, MINUTE } from '../../shared/utils/time';
import { assistedRating, clock, date, number, signed } from '../utils/format';
import TrendBars, { type TrendBar } from '../components/TrendBars.vue';
import CareerTrend from '../components/CareerTrend.vue';
import Icon from '../components/Icon.vue';
import { barScale, economyTotals, ratedBattles } from '../components/trend-values';

const router = useRouter(),
  player = usePlayerStore();
const tabs = { sessions: 'Sessions', economy: 'Economy', maps: 'Maps', career: 'Career' };
type Tab = keyof typeof tabs;
const active = ref<Tab>('sessions');
const ranges = [
  { id: 1, label: 'Today' },
  { id: 3, label: '3 days' },
  { id: 7, label: '7 days' },
  { id: 30, label: '30 days' },
  { id: 0, label: 'All time' },
];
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
    if (id === request) loading.value = false;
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

const sessionMetric = ref<'avgDamage' | 'wn8' | 'winRate'>('avgDamage');
const sessionOptions = { avgDamage: 'Avg damage', wn8: 'WN8', winRate: 'Win rate' };
const sessionBars = computed<TrendBar[]>(() =>
  sessions.value
    .slice()
    .reverse()
    .map((s) => {
      const value = s.battles ? (s[sessionMetric.value] ?? null) : null;
      const amount = value == null ? null : Math.round(value * 10) / 10;
      const label = amount == null ? 'No data' : number(amount) + (sessionMetric.value === 'winRate' ? '%' : '');
      return {
        id: String(s.startedAt),
        amount,
        date: date.format(s.startedAt),
        to: sessionLink(s),
        detail: sessionDate(s) + ' · ' + label + ' · ' +
          (sessionMetric.value === 'wn8' ? ratedBattles(s.rated, s.total) : s.battles + '/' + s.total + ' results'),
        partial: s.reports < s.total,
      };
    }),
);
const economyBars = computed<TrendBar[]>(() =>
  economy.value.map((d) => ({
    id: d.day,
    amount: d.netCredits,
    date: localDate(d.day),
    to: dayLink(d),
    detail: localDate(d.day) + ' · ' + signed(d.netCredits) + ' credits · ' + d.battles + ' battles',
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
        (a[sort.value] - b[sort.value]) * (ascending.value ? 1 : -1) ||
        b.battles - a.battles ||
        a.mapName.localeCompare(b.mapName),
    ),
);
const mapMax = computed(() => barScale(sort.value, filteredMaps.value.map((m) => m[sort.value])));
const mapValue = (m: ReplayMapStat, key: MapSort) =>
  key === 'winRate' ? m.winRate.toFixed(1) + '%' : number(m[key]);
const career = computed(() => player.playerInfo?.statistics);
const playerWR = computed(() => (career.value?.battles ? (100 * career.value.wins) / career.value.battles : null));
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h2>Trends</h2>
      <div class="tabs" aria-label="Trends">
        <button v-for="(label, key) in tabs" :key="key" :aria-pressed="active === key" @click="active = key">
          {{ label }}
        </button>
      </div>
    </div>

    <div v-if="active === 'sessions'" class="spread">
      <p class="note">Random battles · A gap over 30 minutes between starts opens a new session.</p>
      <select v-model="sessionLimit" class="field" aria-label="Number of sessions">
        <option v-for="n in [10, 30, 60, 100]" :key="n" :value="n">Last {{ n }} sessions</option>
      </select>
    </div>
    <div v-else-if="active !== 'career'" class="spread">
      <p class="note">Random battles · Full reports only · Local dates</p>
      <div class="tabs" aria-label="Time range">
        <button v-for="range in ranges" :key="range.id" :aria-pressed="days === range.id" @click="days = range.id">
          {{ range.label }}
        </button>
      </div>
    </div>

    <div v-if="error" role="alert" class="spread error-line mt-3">
      {{ error }}<button class="btn" @click="load()">Retry</button>
    </div>
    <div v-else-if="loading && !currentData.length" class="blank mt-4" role="status">
      Loading {{ tabs[active].toLowerCase() }}…
    </div>
    <section v-else-if="active === 'career'">
      <div v-if="player.error" class="spread error-line">
        {{ player.error }}<button class="btn" :disabled="player.loading" @click="player.fetchPlayerInfo(true)">Retry</button>
      </div>
      <div v-else-if="!career" class="spread note mb-3">
        <span>{{ player.loading ? 'Reading WG career data…' : 'Sync Wargaming to see your current career ratings.' }}</span>
        <button class="btn" :disabled="player.loading" @click="player.fetchPlayerInfo(true)">Sync WG data</button>
      </div>
      <div v-if="career" class="figures">
        <div>
          <span class="metric-label">WG battles</span><strong>{{ number(career.battles) }}</strong>
        </div>
        <div>
          <span class="metric-label">Win rate</span
          ><strong>{{ playerWR != null ? playerWR.toFixed(1) + '%' : '—' }}</strong>
        </div>
        <div>
          <span class="metric-label">WN8</span
          ><strong>{{ player.playerInfo?.wn8 != null ? number(player.playerInfo.wn8) : '—' }}</strong>
          <span class="note">{{ ratedBattles(player.playerInfo?.wn8RatedBattles, career.battles) }}</span>
        </div>
        <div :title="assistedRating">
          <span class="metric-label">WN8 + assist</span
          ><strong>{{ player.playerInfo?.wnx != null ? number(player.playerInfo.wnx) : '—' }}</strong>
        </div>
        <div>
          <span class="metric-label">Avg damage</span
          ><strong>{{ career.battles ? number(Math.round(career.damage_dealt / career.battles)) : '—' }}</strong>
        </div>
      </div>
      <div v-if="recent?.battles" class="tools note mb-3">
        <b class="text-fg">Local replays</b>
        <strong class="rating" :style="{ '--rating': getWn8Color(recent.wn8) }"
          >{{ number(recent.wn8) }} WN8</strong
        >
        <strong class="rating" :style="{ '--rating': getWn8Color(recent.wnx) }" :title="assistedRating"
          >{{ number(recent.wnx) }} WN8 + assist</strong
        >
        <span
          >{{ number(recent.battles) }} rated from up to 1,000 recent Random Battle results, including
          individual counter estimates.</span
        >
      </div>
      <CareerTrend :snapshots="progress" />
    </section>
    <div v-else-if="!currentData.length" class="blank mt-4">
      <h3>{{ active === 'sessions' ? 'No sessions yet' : 'No full battle reports in this range' }}</h3>
      <button v-if="active !== 'sessions' && days" class="btn" @click="days = 0">Show all time</button>
      <router-link v-else class="btn" to="/settings">Check replay folder</router-link>
    </div>
    <section v-else-if="active === 'sessions'">
      <div class="spread mt-2">
        <h3 class="section-title">{{ sessions.length }} {{ sessions.length === 1 ? 'session' : 'sessions' }}</h3>
        <div class="tabs" aria-label="Session metric">
          <button
            v-for="(label, key) in sessionOptions"
            :key="key"
            :aria-pressed="sessionMetric === key"
            @click="sessionMetric = key"
          >
            {{ label }}
          </button>
        </div>
      </div>
      <TrendBars v-model="focus" :bars="sessionBars" :ceiling="sessionMetric === 'winRate' ? 100 : undefined" />
      <p class="note mb-2">
        Select a bar or row to review the battles. Stripes mark missing reports. Credits use full reports only.
      </p>
      <div class="overflow-x-auto">
        <table class="data-table linked">
          <thead>
            <tr>
              <th>Session start</th>
              <th>Time</th>
              <th title="Known results / all random battles">Results</th>
              <th title="Wins / losses / draws">W / L / D</th>
              <th>Win rate</th>
              <th>Avg damage</th>
              <th>WN8</th>
              <th :title="assistedRating">WN8 + assist</th>
              <th>Net credits</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="s in sessions"
              :key="s.startedAt"
              :class="{ related: focus === String(s.startedAt) }"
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
                  ' full reports, ' +
                  (s.battles - s.reports) +
                  ' reconstructed, ' +
                  (s.total - s.battles) +
                  ' pending'
                "
              >
                {{ s.battles }} / {{ s.total }}
              </td>
              <td>{{ record(s) }}</td>
              <td>{{ s.battles ? s.winRate.toFixed(1) + '%' : '—' }}</td>
              <td>{{ s.battles ? number(s.avgDamage) : '—' }}</td>
              <td :title="ratedBattles(s.rated, s.total)">
                <span v-if="s.wn8 != null" class="rating" :style="{ '--rating': getWn8Color(s.wn8) }">{{
                  number(s.wn8)
                }}</span
                ><span v-else>—</span>
                <small v-if="s.rated !== s.total" class="block dim">{{ ratedBattles(s.rated, s.total) }}</small>
              </td>
              <td>{{ s.wnx != null ? number(s.wnx) : '—' }}</td>
              <td :class="s.reports ? money(s.netCredits) : 'dim'" :title="s.reports + ' full reports'">
                {{ s.reports ? signed(s.netCredits) : '—' }}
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
          <span class="metric-label">Gross</span><strong>{{ number(finances.grossCredits) }}</strong>
        </div>
        <div>
          <span class="metric-label">Repairs</span><strong>{{ number(finances.totalRepairs) }}</strong>
        </div>
        <div>
          <span class="metric-label">Other costs</span><strong>{{ number(finances.otherCosts) }}</strong>
        </div>
        <div>
          <span class="metric-label">Net credits</span
          ><strong :class="money(finances.netCredits)">{{ signed(finances.netCredits) }}</strong>
        </div>
        <div>
          <span class="metric-label">Per battle</span
          ><strong>{{ signed(Math.round(finances.netCredits / finances.battles)) }}</strong>
        </div>
        <div>
          <span class="metric-label">Reports</span><strong>{{ number(finances.battles) }}</strong>
        </div>
      </div>
      <div class="spread">
        <h3 class="section-title">Net credits by active day</h3>
        <span class="note">Select a day to see its battles.</span>
      </div>
      <TrendBars v-if="economy.length > 1" v-model="focus" :bars="economyBars" signed />
      <div class="overflow-x-auto">
        <table class="data-table linked">
          <thead>
            <tr>
              <th>Date</th>
              <th>Battles</th>
              <th>Win rate</th>
              <th>Gross</th>
              <th>Repairs</th>
              <th>Other costs</th>
              <th>Per battle</th>
              <th>Net credits</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="d in economy.slice().reverse()"
              :key="d.day"
              :class="{ related: focus === d.day }"
              @mouseenter="focus = d.day"
              @mouseleave="focus = undefined"
              @click="router.push(dayLink(d))"
            >
              <td>
                <router-link :to="dayLink(d)" @click.stop>{{ localDate(d.day) }}</router-link>
              </td>
              <td>{{ number(d.battles) }}</td>
              <td>{{ ((100 * d.wins) / d.battles).toFixed(1) }}%</td>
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
        <h3 class="section-title">{{ filteredMaps.length }} of {{ maps.length }} maps</h3>
        <label class="tools note"
          >Minimum battles
          <select v-model="minBattles" class="field">
            <option v-for="n in [1, 3, 5, 10, 20, 50]" :key="n" :value="n">{{ n }}</option>
          </select>
        </label>
      </div>
      <div v-if="!filteredMaps.length" class="blank">
        <h3>No map meets this minimum</h3>
        <button class="btn" @click="minBattles = 1">Show every map</button>
      </div>
      <template v-else>
        <p class="note mb-3">
          {{ sort === 'winRate'
            ? 'Win rate bars use a fixed scale from 0 to 100%.'
            : 'Bars show ' + mapColumns[sort].toLowerCase() + ' relative to the highest visible value.' }}
          Select a map to review its battles.
        </p>
        <div class="overflow-x-auto">
          <table class="data-table linked">
            <thead>
              <tr>
                <th>Map</th>
                <th title="Wins / losses / draws">W / L / D</th>
                <th
                  v-for="(label, key) in mapColumns"
                  :key="key"
                  :aria-sort="sort === key ? (ascending ? 'ascending' : 'descending') : 'none'"
                >
                  <button @click="sortBy(key)">
                    {{ label }}{{ sort === key ? (ascending ? ' ↑' : ' ↓') : '' }}
                  </button>
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in filteredMaps" :key="m.mapName" @click="router.push(mapLink(m))">
                <td>
                  <router-link :to="mapLink(m)" @click.stop>{{
                    normalizeMapName(m.mapName) || 'Unknown map'
                  }}</router-link>
                  <span class="meter"><i :style="{ width: (m[sort] / mapMax) * 100 + '%' }" /></span>
                </td>
                <td>{{ record(m) }}</td>
                <td
                  v-for="(_, key) in mapColumns"
                  :key="key"
                  :class="{ rating: key === 'winRate', 'font-bold': key === sort }"
                  :style="{ '--rating': getWrColor(m.winRate) }"
                >
                  {{ mapValue(m, key) }}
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
