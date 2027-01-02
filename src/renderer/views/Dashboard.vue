<script setup lang="ts">
import TankChoice from '../components/TankChoice.vue';
import NotebookList from '../components/NotebookList.vue';
import SessionForm from '../components/SessionForm.vue';
import BattleBrief from '../components/BattleBrief.vue';
import TankLabel from '../components/TankLabel.vue';
import TankSelect from '../components/TankSelect.vue';
import TankThumbnail from '../components/TankThumbnail.vue';
import TankTier from '../components/TankTier.vue';
import MasteryBadge from '../components/MasteryBadge.vue';
import { mapLabel, language, tr } from '../i18n';
import { computed, defineAsyncComponent, ref, shallowRef, watch, onDeactivated, onBeforeUnmount, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { dayOptions } from '../../shared/utils/periods';
import type { BattleRecord, SessionPeriod, SessionReview, SessionSort, SessionQuery } from '../../shared/types';
import { clock, date, fixed, number, signed } from '../utils/format';
import { useBattleSelection } from '../composables/useBattleSelection';
import { uiEvent } from '../diagnostics';
import { useGoal } from '../composables/useGoal';
import { criterion, recommendation } from '../utils/drill';
import { useScanStore } from '../stores/scan';
import { useConfigStore } from '../stores/config';
import { usePlayerStore } from '../stores/player';
import { useToastStore } from '../stores/toast';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { hasBattleCoach, isCoachBattle, battleCoachHint, battleStatus, battleTimes } from '../utils/battleStatus';
import SessionDetails from '../components/SessionDetails.vue';
import SessionCard from '../components/SessionCard.vue';
import RecentBattles from '../components/RecentBattles.vue';
import BattleChart from '../components/BattleChart.vue';
import { useBattleStore } from '../stores/battle';
import CoachAvailability from '../components/CoachAvailability.vue';
import NextBattle from '../components/NextBattle.vue';
import PanelDialog from '../components/PanelDialog.vue';
import Icon from '../components/Icon.vue';

const SessionTanks = defineAsyncComponent(() => import('../components/SessionTanks.vue'));
const strip = ref<InstanceType<typeof SessionTanks>>();
let restoreTankFocus: string | undefined;
const periods = [
  ['last', 'Last session'],
  ...dayOptions,
  ['all', 'All random'],
  ['library', 'All modes'],
] as const;
const route = useRoute(),
  router = useRouter(),
  scan = useScanStore(),
  player = usePlayerStore(),
  config = useConfigStore(),
  toast = useToastStore();
const account = computed(() => {
  const info = player.playerInfo;
  return info && info.accountId === config.config?.accountId && info.region === config.config.region ? info : undefined;
});
const review = shallowRef<SessionReview | null>(null);
const reviewedTank = ref<string>();
const loading = ref(false),
  error = ref('');
const selected = useBattleSelection(review);
const battleStore = useBattleStore();
function openBattle(battle: BattleRecord, view?: 'coach' | 'stats') {
  battleStore.openBattle(battle, view, undefined, { ...filters.value, sort: sort.value, ascending: ascending.value, earlyOnly: earlyOnly.value });
}
const info = ref<'details' | 'coach'>();
function explainCoach(battle?: BattleRecord) {
  selected.value = battle ?? null;
  info.value = 'coach';
}
function closeCoachHelp() {
  selected.value = null;
  info.value = undefined;
}
const highlight = ref<number | null>(null);
const latest = computed(() => review.value?.chart.at(-1));
const focused = computed(() => {
  const r = review.value;
  return (
    r?.chart.find((b) => b.id === highlight.value) ??
    r?.rows.find((b) => b.id === highlight.value) ??
    latest.value
  );
});
const earlyOnly = ref(false);
function toggleEarly() {
  earlyOnly.value = !earlyOnly.value;
  log.value?.resetScroll();
  void load();
}
const compactScreen = window.matchMedia('(max-height: 740px)');
const preference = ref(localStorage.getItem('hd-chart'));
const compact = ref(compactScreen.matches);
const resize = () => { compact.value = compactScreen.matches; };
compactScreen.addEventListener('change', resize);
onBeforeUnmount(() => compactScreen.removeEventListener('change', resize));
const hidden = computed(() => preference.value == null ? compact.value : preference.value === 'hidden');
function toggle() {
  preference.value = hidden.value ? 'visible' : 'hidden';
  localStorage.setItem('hd-chart', preference.value);
}
const { run } = useGoal();
const training = ref(false);
const sample = ref<HTMLElement>();
let restoreSampleFocus = false;
const log = ref<InstanceType<typeof RecentBattles>>();
const limit = 20;
const filters = ref<SessionQuery>({ period: 'last' });
const switchingTank = computed(() => loading.value && !!review.value && reviewedTank.value !== filters.value.tankKey);
const prefsKey = 'hd-log:' + config.config?.region + ':' + config.config?.accountId;
const sorts: SessionSort[] = ['playedAt', 'tankName', 'mapName', 'result', 'lifeTime', 'damage', 'assist', 'kills', 'wn8', 'wnx'];
function preferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(prefsKey) || '{}');
    return {
      sort: sorts.find(k => k === saved?.sort) ?? 'playedAt',
      ascending: saved?.ascending === true,
      period: periods.find(([k]) => k === saved?.period)?.[0],
      reports: saved?.reports === true,
      tank: typeof saved?.tank === 'string' && saved.tank.length <= 256 ? saved.tank : undefined,
    };
  } catch { return { sort: 'playedAt' as const, ascending: false }; }
}
const initial = preferences();
const sort = ref<SessionSort>(initial.sort), ascending = ref(initial.ascending);
function remember() {
  const { period, tankKey, day, sessionStart, fromMs, mapName, reportsOnly } = filters.value;
  const before = preferences();
  const scope = day || sessionStart || fromMs || mapName ? before : { period, reports: !!reportsOnly, tank: tankKey };
  try { localStorage.setItem(prefsKey, JSON.stringify({ ...scope, sort: sort.value, ascending: ascending.value })); }
  catch { /* Filters still work when storage is disabled. */ }
}
const library = computed(() => filters.value.period === 'library');
const session = computed(() => filters.value.period === 'last' || filters.value.sessionStart != null);
const libraryNote = 'Includes battles with unknown modes. Ratings require a known Random Battle and expected values.';
const otherModes = ref(false);
const stats = computed(() => (filters.value.reportsOnly ? review.value?.reports : review.value?.combined));
const single = computed(() => !library.value && review.value?.count === 1 ? latest.value : undefined);
const summary = computed(() => !error.value && !library.value && !single.value && !!stats.value?.battles);
const counters = computed(() => review.value ? review.value.combined.battles - review.value.reports.battles : 0);
const missing = computed(() => review.value ? review.value.total - review.value.combined.battles : 0);
const showCoachRecovery = computed(() => {
  const r = review.value;
  if (!r || earlyOnly.value || filters.value.reportsOnly) return false;
  if (library.value) return r.rows.some(b => isCoachBattle(b) && !hasBattleCoach(b));
  return r.total > r.reports.battles;
});
async function retryReports() {
  const result = await scan.scan(false, true);
  if (!result || result.errors) return;
  if (result.added || result.backfilled) toast.scan(result);
  else toast.show(tr('No new reports found. Coach can only review a battle if WoT saved its individual result.'));
}
const evidence = computed(() => {
  const d = review.value && recommendation(review.value);
  if (!d?.insight) return [];
  return d.insight.family === 'opening' ? d.insight.evidenceIds : d.evidence.map((b) => b.id);
});
const timing = computed(() => {
  const r = review.value;
  if (!r?.startedAt || !r.endedAt) return '';
  const start = date.format(r.startedAt),
    end = date.format(r.endedAt);
  if (start === end && clock.format(r.startedAt) === clock.format(r.endedAt))
    return start + ' · ' + clock.format(r.startedAt);
  return start === end
    ? `${start} · ${clock.format(r.startedAt)}–${clock.format(r.endedAt)}`
    : `${start} · ${clock.format(r.startedAt)} – ${end} · ${clock.format(r.endedAt)}`;
});
let generation = 0;
async function load(offset = 0, anchorId?: number, jump = false) {
  const id = ++generation;
  const start = performance.now();
  const version = scan.battlesVersion;
  const full = !!filters.value.reportsOnly;
  error.value = '';
  loading.value = true;
  try {
    const result = await window.api.getSessionReview({
      ...filters.value,
      sort: sort.value,
      ascending: ascending.value,
      offset,
      limit,
      anchorId,
      earlyOnly: earlyOnly.value,
    }, language.value);
    if (id !== generation) {
      uiEvent('session-view', 'cancel', { version, full });
      return;
    }
    reviewedTank.value = filters.value.tankKey;
    review.value = result;
    if (!result.count && !library.value && filters.value.period === 'last' && !narrowed.value) {
      void window.api.getBattlesCount().then(count => {
        if (id === generation) otherModes.value = count > 0;
      }).catch(() => { /* Keep the replay folder action available. */ });
    }
    if (highlight.value !== focused.value?.id) highlight.value = null;
    await nextTick();
    if (id !== generation) return;
    if (jump) log.value?.jump();
    if (restoreTankFocus && document.activeElement === document.body) strip.value?.focusTank(restoreTankFocus);
    restoreTankFocus = undefined;
    if (restoreSampleFocus && document.activeElement === document.body)
      sample.value?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    restoreSampleFocus = false;
    const match = result.count === (full ? result.reports.battles : result.total)
      && (!full || result.rows.every(hasBattleCoach)) && result.rows.every(b =>
        (!filters.value.tankKey || b.tankKey === filters.value.tankKey) &&
        (!filters.value.mapName || b.mapName === filters.value.mapName));
    uiEvent('session-view', !match ? 'warn' : result.count ? 'ok' : 'empty', {
      route: '/', version, full, match, count: result.count, total: result.total, durationMs: Math.round(performance.now() - start),
    });
  } catch (e) {
    uiEvent('session-view', id === generation ? 'error' : 'cancel', { version, full });
    if (id === generation) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (id === generation) loading.value = false;
  }
}
function refresh() {
  const r = review.value;
  void load(r?.offset ?? 0, r && (r.offset || log.value?.scrolled()) ? r.rows[0]?.id : undefined);
}
function changeSort(key: SessionSort) {
  ascending.value = key === sort.value ? !ascending.value : ['tankName', 'mapName', 'result'].includes(key);
  sort.value = key;
  remember();
  log.value?.resetScroll();
  void load();
}
function selectPeriod(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  const option = periods.find(([key]) => String(key) === value);
  if (option) choosePeriod(option[0]);
}
function choosePeriod(period: SessionPeriod, reset = false) {
  const keep = !reset && period !== 'library';
  void router.push({
    path: '/',
    query: {
      period: String(period),
      tank: keep ? filters.value.tankKey : undefined,
      map: keep ? filters.value.mapName : undefined,
      reports: keep && filters.value.reportsOnly ? '1' : undefined,
    },
  });
}
function tank(key: string) {
  void router.push({ path: '/', query: { ...route.query, period: String(filters.value.period),
    reports: filters.value.reportsOnly ? '1' : undefined, tank: key || undefined } });
}
function toggleTank(key: string) {
  restoreTankFocus = key;
  tank(filters.value.tankKey === key ? '' : key);
}
function reports() {
  restoreSampleFocus = true;
  info.value = undefined;
  void router.push({
    path: '/',
    query: { ...route.query, period: String(filters.value.period), tank: filters.value.tankKey, reports: filters.value.reportsOnly ? undefined : '1' },
  });
}
const activeFilters = computed(() => {
  const f = filters.value;
  return [
    f.mapName ? mapLabel(f.mapName) : '',
    f.day,
    f.fromMs && Number.isFinite(new Date(f.fromMs).getTime()) ? tr('Since ') + date.format(f.fromMs) : '',
  ]
    .filter(Boolean)
    .join(' · ');
});
const narrowed = computed(() => !!(activeFilters.value || filters.value.tankKey || filters.value.reportsOnly
  || filters.value.sessionStart || typeof filters.value.period === 'number'));
const { markSeen } = useBattlesInvalidation(refresh);
let initialized = '';
watch(
  () => route.fullPath,
  (_, previous) => {
    if (route.path !== '/' || initialized === route.fullPath) return;
    // A fresh start or a return through the main menu restores the last
    // regular selection. Explicit links and Back within the log take priority.
    const saved = !Object.keys(route.query).length && !previous?.startsWith('/?') ? preferences() : undefined;
    initialized = route.fullPath;
    // A changed route already loads the latest version on reactivation.
    markSeen();
    const q = route.query;
    const text = (k: string) => (typeof q[k] === 'string' && q[k] ? String(q[k]) : undefined);
    const period = periods.find(([k]) => String(k) === q.period)?.[0] ?? saved?.period ?? 'last';
    const next: SessionQuery = {
      period,
      tankKey: text('tank') ?? saved?.tank,
      mapName: text('map'),
      day: text('day'),
      sessionStart: Number(q.session) || undefined,
      fromMs: Number(q.fromMs) || undefined,
      reportsOnly: period !== 'library' && (q.reports === '1' || !!saved?.reports),
    };
    // A tank selection only changes the results. Keep the strip, its keyboard
    // focus and its horizontal page while the next selection is loading.
    const current = filters.value;
    const sameScope = current.period === next.period && current.day === next.day &&
      current.sessionStart === next.sessionStart && current.fromMs === next.fromMs &&
      current.mapName === next.mapName && current.reportsOnly === next.reportsOnly;
    filters.value = next;
    remember();
    earlyOnly.value = false;
    otherModes.value = false;
    highlight.value = null;
    if (!sameScope) review.value = null;
    info.value = undefined;
    training.value = false;
    selected.value = null;
    void load();
  },
  { immediate: true },
);
onDeactivated(() => {
  training.value = false;
  info.value = undefined;
  selected.value = null;
});
</script>

<template>
  <div class="page" :aria-busy="loading">
    <nav v-if="review?.count && !library" class="shortcuts" :aria-label="$t('Session shortcuts')">
      <button class="btn" @click="training = true">{{ $t('Skip to training') }}</button>
      <button v-if="!single" class="btn" @click="log?.focusLog()">{{ $t('Skip to battle log') }}</button>
    </nav>
    <header class="page-head">
      <div class="heading">
        <h2>{{ library ? $t('Replay library') : filters.sessionStart ? $t('Saved session') : session ? $t('Session review') : $t('Battle overview') }}</h2>
        <p
          class="note"
          :title="
            session
              ? $t('A new session starts after a gap of over 30 minutes between Random Battle starts.')
              : $t('Battle times for the selected filters, including the final battle’s duration.')
          "
        >
          <Icon v-if="timing" name="calendar" /> {{ timing }}
          <strong v-if="review?.count && !library">· {{ number(review.count) }} {{ $noun(review.count, 'battle') }}</strong>
        </p>
      </div>
      <div class="tools">
        <NotebookList />
        <TankChoice />
        <button v-if="!library && review?.total && stats" class="action" :disabled="switchingTank" @click="info = 'details'">
          {{ $t('Details') }} <Icon name="chev" class="w-3" />
        </button>
      </div>
      <div v-if="!library && account && (account.wtr != null || account.personalRating != null)" class="account">
        <span>{{ $t('Account') }}</span>
        <span v-if="account.wtr != null" :title="$t('World of Tanks Rating for this account')">WTR <b>{{ number(account.wtr) }}</b></span>
        <span v-if="account.personalRating != null" :title="$t('Personal Rating for this account')">PR <b>{{ number(account.personalRating) }}</b></span>
      </div>
    </header>
    <SessionTanks v-if="!library && !error && review?.sessionTanks?.length" ref="strip" :tanks="review.sessionTanks" :selected="filters.tankKey"
      :aria-label="session ? $t('Session tanks') : $t('Tanks in this period')" @select="toggleTank" />
    <div class="tools sample">
      <div class="tools filters">
        <select
          class="field"
          :aria-label="$t('Period')"
          :value="filters.sessionStart || filters.day || filters.fromMs ? 'custom' : filters.period"
          @change="selectPeriod"
        >
          <option v-if="filters.sessionStart || filters.day || filters.fromMs" disabled value="custom">
            {{ filters.sessionStart ? $t('Saved session') : filters.day ? $t('Selected day') : $t('Custom range') }}
          </option>
          <option v-for="[key, label] of periods" :key="key" :value="key">{{ $t(label) }}</option>
        </select>
        <TankSelect :aria-label="$t('Tank')" :model-value="filters.tankKey ?? ''" :all-label="$t('All tanks')"
          empty-value="" :tanks="review?.tanks ?? []" @update:model-value="tank(String($event ?? ''))" />
      </div>
      <template v-if="!error && !library && review?.total">
        <div v-if="review.total > 1 || filters.reportsOnly" ref="sample" class="tabs segmented" role="group" :aria-label="$t('Results to include')">
          <button :aria-pressed="!filters.reportsOnly" @click="filters.reportsOnly && reports()">
            {{ $t('All') }} · {{ number(review.total) }}
          </button>
          <button :aria-pressed="!!filters.reportsOnly" :disabled="!review.reports.battles" @click="!filters.reportsOnly && reports()">
            {{ $t('Full reports') }} · {{ number(review.reports.battles) }}
          </button>
        </div>
        <span v-if="!single && !filters.reportsOnly && counters" class="note">
          {{ $t('{0} from counters (≈)', number(counters)) }}
        </span>
        <span v-if="!single && !filters.reportsOnly && missing" class="tools note text-gold">
          <Icon name="alert" /> {{ number(missing) }} {{ $t('unresolved') }}
        </span>
        <button class="action coach-rule" :title="$t('When does the coach work?')" aria-haspopup="dialog" @click="explainCoach()">
          <Icon name="info" /> <span>{{ $t('When does the coach work?') }}</span>
        </button>
        <button v-if="!run" class="btn training ml-auto" :disabled="switchingTank" @click="training = true">
          <Icon name="coach" /> {{ $t('Tips and training') }} <Icon name="chev" />
        </button>
      </template>
    </div>
    <div v-if="activeFilters || filters.sessionStart" class="tools mb-2">
      <router-link v-if="filters.sessionStart" class="action" to="/?period=last">{{ $t('Back to last session') }}</router-link>
      <template v-if="activeFilters">
        <b>{{ $t(activeFilters) }}</b>
        <button class="action" @click="choosePeriod(filters.period, true)">{{ $t('Clear filters ×') }}</button>
      </template>
    </div>
    <div v-if="error" class="error-line" role="alert">
      {{ $t(error) }} <button class="btn" @click="refresh">{{ $t('Retry') }}</button>
    </div>
    <div v-else-if="!review" class="dim" role="status">{{ $t('Reading your battles…') }}</div>
    <div v-else-if="review.count || (filters.reportsOnly && review.total)" class="results" :inert="switchingTank">
      <p v-if="library && !showCoachRecovery" class="note library-note">
        {{ $t(libraryNote) }}
      </p>
      <div v-if="showCoachRecovery" class="coach-recovery">
        <Icon name="coach" class="text-gold" />
        <p>
          {{ library ? $t('If Coach is unavailable for a Random Battle,') : $t('If the Coach option is unavailable,') }}
          <strong>{{ $t('try opening that battle’s result in the WoT garage.') }}</strong> <span>{{
            config.config?.autoRefresh === false ? $t('Then scan again.') : $t('Wait for the next scan.')
          }}</span>
        </p>
        <button class="btn ml-auto" :disabled="scan.scanning" @click="retryReports">
          <Icon name="scan" /> {{ scan.scanning ? $t('Scanning…') : $t('Retry scan') }}
        </button>
      </div>
      <div v-if="summary" class="cover">
        <SessionCard :review="review" :filters="filters" />
        <p v-if="review.lastChange && latest" class="note change">
          {{ $t('Change after') }} {{ mapLabel(latest.mapName) }} · {{ clock.format(latest.playedAt) }}
        </p>
      </div>
      <section v-else-if="single" class="single cover" :aria-label="$t('Battle log')">
        <div class="tools">
          <TankThumbnail :image-key="single.tankKey" :tank-id="single.tankId" :type="single.tankType" />
          <h3 class="section-title"><TankTier :tier="single.tankTier" :image-key="single.tankKey" :tank-id="single.tankId" /> {{ single.tankName }} · {{ mapLabel(single.mapName) }}</h3>
          <b class="uppercase" :class="single.result">{{ $t(battleStatus(single, scan.lastScan || Date.now())) }}</b>
        </div>
        <div class="tools note my-2">
          <span>{{ clock.format(single.playedAt) }}</span>
          <MasteryBadge :rank="single.markOfMastery" />
          <span v-if="single.source === 'report'">{{ $t('Garage') }}</span>
          <span v-else-if="single.source === 'replay'">{{ $t('Replay') }}</span>
          <span v-if="battleTimes(single) !== '—'">{{ $t('Alive / Battle') }} · {{ battleTimes(single) }}</span>
        </div>
        <SessionCard v-if="stats?.battles" :review="review" :filters="filters" />
        <div class="tools mt-3">
          <button class="btn stats" @click="openBattle(single, 'stats')">
            <Icon name="session" />{{ $t(single.result === 'incomplete' ? 'Details' : 'Statistics') }}
          </button>
          <button v-if="hasBattleCoach(single)" class="btn primary coach" @click="openBattle(single, 'coach')">
            <Icon name="coach" />{{ $t('Coach') }}
          </button>
          <template v-else>
            <button class="btn coach-help" aria-haspopup="dialog" @click="explainCoach(single)">
              <Icon name="info" /> {{ $t('Coach') }}
            </button>
            <p class="note">{{ $t(battleCoachHint(single, scan.lastScan || Date.now())) }}</p>
          </template>
          <router-link class="action" to="/?period=library">{{ $t('All battles') }} <Icon name="next" /></router-link>
        </div>
      </section>
      <div v-if="!library && stats?.battles && (review.count > 1 || review.reports.battles)" class="totals">
        <span v-if="review.count > 1">{{ $t('Frags / battle') }} <b>{{ fixed(stats.avgFrags, 2) }}</b></span>
        <template v-if="review.reports.battles">
          <span v-if="review.reports.battles < review.count" class="coverage">
            {{ number(review.reports.battles) }} {{ $noun(review.reports.battles, 'full report') }}
          </span>
          <span :title="$t('Tanks with Marks of Excellence on the gun in full reports')">
            <Icon name="marks" /> MoE <b>{{ review.markedTanks }} {{ $noun(review.markedTanks, 'tank') }}</b>
          </span>
          <span><Icon name="xp" /> {{ $t('XP') }} <b>{{ number(review.totalXp) }}</b></span>
          <span>
            <Icon name="coins" /> {{ $t('Net credits') }}
            <b :class="{ positive: stats.totalNetCredits > 0, negative: stats.totalNetCredits < 0 }">{{ signed(stats.totalNetCredits) }}</b>
          </span>
        </template>
      </div>
      <SessionForm v-if="review.form?.length" :signals="review.form" />
      <BattleBrief v-if="filters.period === 'last' && !narrowed" :review="review" />
      <button v-if="run && !library" class="tools drill" @click="training = true">
        <Icon name="pin" /> {{ run.finished ? $t('Completed') : $t('Active drill') }} · {{ run.battles.length }}/5
        <b><TankLabel :image-key="run.goal.key" :name="run.goal.name" /> · {{ criterion(run.goal) }}</b><Icon name="chev" class="ml-auto" />
      </button>
      <p v-if="!review.count" class="blank">
        {{ $t('No full reports here yet. Select All to see counters and pending results.') }}
      </p>
      <template v-else-if="!single">
        <BattleChart
          v-if="!hidden && !library && review.chart.some((b) => b.result !== 'incomplete')"
          :review="review"
          :highlight="focused?.id ?? null"
          :evidence="evidence"
          @focus="highlight = $event"
          @open="openBattle"
        />
        <RecentBattles
          ref="log"
          :review="review"
          :sort="sort"
          :ascending="ascending"
          :loading="loading"
          :limit="limit"
          :hidden="hidden"
          :library="library"
          :early-only="earlyOnly"
          :highlight="focused?.id ?? null"
          :evidence="evidence"
          @filter="toggleEarly"
          @coach-help="explainCoach"
          @open="openBattle"
          @sort="changeSort"
          @focus="highlight = $event"
          @toggle="toggle"
          @page="load($event, undefined, true)"
        />
      </template>
      <p v-if="library && showCoachRecovery" class="note mt-2">{{ $t(libraryNote) }}</p>
      <p v-if="!library && stats?.wnxFallback" class="note mt-2">* {{ $t('Tomato.gg uses fallback values for some tanks in this sample.') }}</p>
      <p v-if="!library && stats?.battles && !stats.rated" class="note mt-2">
        {{ review.expectedAt == null
          ? $t('WN8 needs XVM values. Choose Sync WG data in the player menu when online.')
          : $t('WN8 unavailable. No selected results match a tank with known XVM values.') }}
      </p>
      <p v-if="!library && stats?.battles && stats.wnxRated < stats.battles" class="note mt-2">
        {{ $t('WNX covers {0} of {1} results. The remaining battles lack complete data or matching tank values.', stats.wnxRated, stats.battles) }}
      </p>
    </div>
    <section v-else-if="!scan.error" class="blank empty">
      <h3>{{ scan.scanning ? $t('Reading your replays…') : $t('No matching battles') }}</h3>
      <p>
        {{
          narrowed
            ? $t('Clear your filters or try a longer period.')
            : otherModes
              ? $t('The library also includes battles outside Random Battles.')
              : $t('In World of Tanks, enable recording for all battles and finish a Random Battle.')
        }}
      </p>
      <div class="tools justify-center mt-4">
        <button v-if="narrowed" class="btn primary" @click="choosePeriod('last', true)">
          {{ $t('Last session') }}
        </button>
        <button v-else-if="otherModes" class="btn primary" @click="choosePeriod('library')">{{ $t('Browse all modes') }}</button>
        <router-link v-else class="btn primary" to="/settings">{{ $t('Check replay folder') }}</router-link>
      </div>
    </section>
    <PanelDialog
      v-if="info === 'details' && review && stats"
      :title="$t('Details · What counts in this selection?')"
      @close="info = undefined"
    >
      <div class="space-y-3">
        <p><b>{{ $t('When does the coach work?') }}</b> {{ $t('The coach reviews single-vehicle Random Battles with a full result from a replay or the garage.') }}</p>
        <p v-if="stats.rated && !review.reports.rated">{{ $t('WN8 lab needs a full Random Battle report with matching XVM values. Counter estimates cannot be simulated.') }}</p>
        <SessionDetails v-if="stats.battles" :stats="stats" :full="review.reports.battles" :estimated="!filters.reportsOnly && review.wnxEstimated" />
        <p>
          {{ $t('Random Battles only. A gap of more than 30 minutes between starts separates sessions. Day filters use local time.') }}
        </p>
        <p>
          <b>{{ number(review.reports.battles) }} {{ $noun(review.reports.battles, 'full report') }}</b> {{ $t('from replays or the garage. These power training, comparisons and session credit totals.') }}
        </p>
        <p v-if="counters">
          <b>{{ number(counters) }} {{ $t('recovered') }}</b> {{ $t('from tank counters. Group totals are included only if the entire group fits. Individual results may still show as pending.') }}
        </p>
        <p v-if="missing">
          <b>{{ number(missing) }} {{ $t('unresolved') }}</b> {{ $t('and excluded from totals.') }}
        </p>
        <p>
          <b>{{ number(stats.rated) }} {{ $t('rated.') }}</b> {{ $t('WN8 uses totals for tanks with known expected values. Changes compare the last session with and without the latest battle in the filter when all reports are complete.') }}
        </p>
        <p>
          {{
            review.expectedAt
              ? $t('XVM values saved ') + date.format(review.expectedAt)
              : $t('No XVM table saved yet. Sync public stats when online.')
          }}
        </p>
        <p v-if="review.wnxUpdatedAt">
          WNX · {{ stats.wnxRated }}/{{ review.count }} · Tomato.gg · {{ date.format(review.wnxUpdatedAt) }}
        </p>
        <router-link v-if="missing" to="/settings#diagnostics" class="action">{{ $t('Diagnostics') }} <Icon name="next" /></router-link>
      </div>
    </PanelDialog>
    <PanelDialog v-if="training && review" :title="$t('Tips and training')" @close="training = false">
      <NextBattle :review="review" @open="openBattle" @select="tank(filters.tankKey === $event ? '' : $event)" />
    </PanelDialog>
    <CoachAvailability
      v-if="info === 'coach'"
      :battle="selected"
      @close="closeCoachHelp"
      @open="info = undefined; openBattle($event, 'coach')"
    />
  </div>
</template>
<style scoped>
.shortcuts:not(:focus-within) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.shortcuts:focus-within {
  display: flex;
  gap: 12px;
  padding: 4px 0;
}

.page-head {
  margin-bottom: 0;
}
.page-head .tools { gap: 8px 18px; }
.heading { display: grid; gap: 4px; flex: 1 0 min(100%, 360px); grid-template-columns: minmax(0, 1fr); }
.page-head .note {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 20px;
}
.page-head .action {
  color: var(--gold);
}
.account, .totals, .totals span {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--muted);
}
.account {
  gap: 12px;
  border-radius: 6px;
  background: var(--card);
  padding: 5px 12px;
}
.account b { margin-left: 3px; font-size: 16px; }
.account b, .totals b:not(.positive,.negative) { color: var(--fg); }
.totals { gap: 4px 22px; flex-wrap: wrap; margin-bottom: 12px; }
.totals svg { width: 16px; height: 16px; }
.coverage { border-left: 1px solid var(--control); padding-left: 16px; }
.cover {
  display: grid;
  margin-bottom: 10px;
  align-content: center;
  grid-template-columns: minmax(0, 1fr);
  gap: clamp(10px, 1.4vh, 18px);
  padding: clamp(14px, 1.9vh, 24px) 34% clamp(16px, 2vh, 26px) clamp(20px, 2vw, 36px);
  background: var(--card);
  border-radius: var(--radius);
  box-shadow: inset 0 0 0 1px var(--line);
  position: relative;
  isolation: isolate;
}
.cover::before {
  content: '';
  position: absolute;
  inset: 0 0 0 auto;
  width: 49%;
  z-index: -1;
  background: url('../assets/sunset.webp') right 42% / cover no-repeat;
  mask-image: linear-gradient(90deg, transparent, #0004 27%, #000 48%);
  border-radius: inherit;
}
.results[inert] { opacity: .5; }
.cover .change { margin-top: -6px; }
.sample {
  gap: 8px 16px;
  align-items: flex-start;
  padding-block: clamp(12px, 1.8vh, 22px);
}
.filters { gap: 8px; }
.sample > .note { min-height: 44px; display: inline-flex; align-items: center; }
.sample .segmented { background: var(--card); }
.sample .segmented [aria-pressed='true'] {
  color: var(--gold);
  background-color: var(--gold-bg);
  box-shadow: none;
}
.training {
  color: var(--gold);
  border-color: color-mix(in srgb, var(--gold) 32%, transparent);
  background: var(--gold-bg);
}
.single { display: block; }
.single h3 { font-size: clamp(28px, 3vw, 50px); }
.single .tank-tier { font-size: .8em; }
.single .note { gap: 12px; }
.coach-recovery, .library-note {
  display: flex;
  align-items: center;
  min-height: 40px;
}
.coach-recovery {
  gap: 8px;
  margin-bottom: 12px;
  border-radius: 4px;
  padding: 2px 6px 2px 10px;
  border-left: 3px solid var(--gold);
  background: var(--gold-bg);
  font-size: 13px;
  line-height: 18px;
}
.coach-recovery span { display: inline-block; }
.coach-recovery button {
  min-height: 44px;
  flex-shrink: 0;
  padding-inline: 10px;
  background: var(--card);
}
.drill {
  min-height: 44px;
  width: 100%;
  border-radius: 7px;
  margin-bottom: 12px;
  color: var(--gold);
  background: var(--gold-bg);
  padding: 6px 12px;
  font-size: 13px;
}
.drill b { color: var(--fg); }
select {
  max-width: 180px;
  padding-inline-start: 12px;
}
@media (width > 1150px) {
  .filters .tank-select { max-width: 218px; }
}
.empty {
  padding: clamp(28px, 6vh, 60px) 24px;
  color: #e0e4eb;
  background: linear-gradient(#0e1014ef, #0e1014af 54%, transparent), url('../assets/convoy.webp') center 72% / cover;
}
.empty h3 { font-size: 32px; color: white; }
@media (max-width: 1150px) {
  .filters, .sample { gap: 8px; }
  .sample .tabs button { padding-inline: 9px; }
  select { max-width: 165px; }
  .page-head .note { font-size: 12px; }
  .page-head .tools { gap: 6px 12px; }
  .heading { flex-basis: min(100%, 300px); }
  .cover { padding-right: 32%; }
  .cover::before { width: 43%; }
}
@media (max-width: 1060px) {
  .coach-rule { min-width: 44px; }
  .coach-rule span { position: absolute; clip-path: inset(50%); width: 1px; overflow: hidden; }
  .training { padding-inline: 9px; }
}
@media (max-width: 900px) {
  .totals { gap: 4px 14px; }
  .filters .field { max-width: 145px; }
  .training svg:last-child { display: none; }
  .cover {
    padding: 18px;
    background: var(--card);
  }
  .cover::before {
    width: 55%;
    mask-image: linear-gradient(90deg, transparent 28%, black 70%), linear-gradient(black 10%, transparent 62%);
    mask-composite: intersect;
  }
  .cover .tools { max-width: 68%; }
}
@media (max-width: 805px) {
  .filters { flex: 1 1 100%; }
  .filters .field { flex: 1; max-width: none; }
}
@media (max-width: 660px) {
  .cover { padding: 14px; }
  .cover::before { width: 100%; height: 176px; mask-image: linear-gradient(90deg, transparent 8%, #0003 52%, black 80%), linear-gradient(black 25%, transparent 70%); }
  .cover .tools { max-width: 100%; }
  .cover > .tools:first-child { max-width: 75%; }
  .page-head h2 { font-size: 26px; }
  .sample .tabs { width: 100%; }
  .sample .tabs button { flex: 1 0 auto; }
  .filters .field { font-size: 12px; padding-left: 7px; }
}
@media (max-height: 800px) and (min-width: 901px) {
  .cover { padding-block: 10px 14px; gap: 8px; min-height: 132px; }
  .page-head h2 { font-size: 28px; }
  .sample { padding-block: 8px; }
}
</style>
