<script setup lang="ts">
import { computed, ref, shallowRef, watch, onDeactivated, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { normalizeMapName } from '../../shared/utils/mapNames';
import type { BattleRecord, SessionPeriod, SessionReview, SessionSort, SessionQuery } from '../../shared/types';
import { clock, date, number } from '../utils/format';
import { recommendation } from '../utils/drill';
import { useScanStore } from '../stores/scan';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import BattleSpotlight from '../components/BattleSpotlight.vue';
import SessionDetails from '../components/SessionDetails.vue';
import SessionCard from '../components/SessionCard.vue';
import RecentBattles from '../components/RecentBattles.vue';
import BattleChart from '../components/BattleChart.vue';
import BattleDebriefModal from '../components/BattleDebriefModal.vue';
import NextBattle from '../components/NextBattle.vue';
import PanelDialog from '../components/PanelDialog.vue';
import Icon from '../components/Icon.vue';

const periods = [
  ['last', 'Last session'],
  [1, 'Today'],
  [3, '3 days'],
  [7, '7 days'],
  [30, '30 days'],
  ['all', 'All random'],
  ['library', 'All modes'],
] as const;
const route = useRoute(),
  router = useRouter(),
  scan = useScanStore();
const review = shallowRef<SessionReview | null>(null);
const loading = ref(false),
  error = ref('');
const selected = ref<BattleRecord | null>(null);
const info = ref(false);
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
const hidden = ref(localStorage.getItem('hd-chart') === 'hidden');
function toggle() {
  hidden.value = !hidden.value;
  localStorage.setItem('hd-chart', hidden.value ? 'hidden' : 'visible');
}
const training = ref<HTMLElement>();
const log = ref<InstanceType<typeof RecentBattles>>();
const limit = 20;
const filters = ref<SessionQuery>({ period: 'last' });
const sort = ref<SessionSort>('playedAt'),
  ascending = ref(false);
const library = computed(() => filters.value.period === 'library');
const stats = computed(() => (filters.value.reportsOnly ? review.value?.reports : review.value?.combined));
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
  return start === end
    ? `${start} · ${clock.format(r.startedAt)}–${clock.format(r.endedAt)}`
    : `${start} · ${clock.format(r.startedAt)} – ${end} · ${clock.format(r.endedAt)}`;
});
let generation = 0;
async function load(offset = 0, anchorId?: number, jump = false) {
  const id = ++generation;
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
    });
    if (id !== generation) return;
    review.value = result;
    if (highlight.value !== focused.value?.id) highlight.value = null;
    if (jump) {
      await nextTick();
      log.value?.jump();
    }
  } catch (e) {
    if (id === generation) error.value = String(e);
  } finally {
    if (id === generation) loading.value = false;
  }
}
function refresh() {
  const r = review.value;
  void load(r?.offset ?? 0, r?.offset ? r.rows[0]?.id : undefined);
}
function changeSort(key: SessionSort) {
  ascending.value = key === sort.value ? !ascending.value : ['tankName', 'mapName', 'result'].includes(key);
  sort.value = key;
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
  void router.push({ path: '/', query: { ...route.query, tank: key || undefined } });
}
function reports() {
  info.value = false;
  void router.push({
    path: '/',
    query: { ...route.query, reports: filters.value.reportsOnly ? undefined : '1' },
  });
}
const activeFilters = computed(() => {
  const f = filters.value;
  return [
    f.mapName ? normalizeMapName(f.mapName) : '',
    f.day,
    f.fromMs && Number.isFinite(new Date(f.fromMs).getTime()) ? 'Since ' + date.format(f.fromMs) : '',
    f.reportsOnly ? 'Full reports only' : '',
  ]
    .filter(Boolean)
    .join(' · ');
});
let initialized = '';
watch(
  () => route.fullPath,
  () => {
    if (route.path !== '/' || initialized === route.fullPath) return;
    initialized = route.fullPath;
    const q = route.query;
    const text = (k: string) => (typeof q[k] === 'string' && q[k] ? String(q[k]) : undefined);
    const period = periods.find(([k]) => String(k) === q.period)?.[0] ?? 'last';
    filters.value = {
      period,
      tankKey: text('tank'),
      mapName: text('map'),
      day: text('day'),
      sessionStart: Number(q.session) || undefined,
      fromMs: Number(q.fromMs) || undefined,
      reportsOnly: q.reports === '1',
    };
    earlyOnly.value = false;
    highlight.value = null;
    review.value = null;
    info.value = false;
    selected.value = null;
    void load();
  },
  { immediate: true },
);
useBattlesInvalidation(refresh);
onDeactivated(() => {
  info.value = false;
  selected.value = null;
});
</script>

<template>
  <div class="page" :aria-busy="loading">
    <nav v-if="review?.count && !library" class="shortcuts" aria-label="Session shortcuts">
      <button class="btn" @click="training?.focus()">Skip to training</button>
      <button class="btn" @click="log?.focusLog()">Skip to battle log</button>
    </nav>
    <header class="page-head">
      <div class="tools">
        <h2>{{ library ? 'Replay library' : filters.sessionStart ? 'Saved session' : 'Session review' }}</h2>
        <p
          class="note"
          :title="
            filters.period === 'last' || filters.sessionStart
              ? 'A new session starts after a gap of over 30 minutes between Random Battle starts.'
              : 'Range of battle times before the tank filter.'
          "
        >
          {{ timing }}
        </p>
      </div>
      <div class="tools filters">
        <span v-if="review?.lastChange && latest" class="note change"
          >Change after {{ normalizeMapName(latest.mapName) }} · {{ clock.format(latest.playedAt) }}</span
        >
        <select
          class="field"
          aria-label="Period"
          :value="filters.sessionStart || filters.day || filters.fromMs ? 'custom' : filters.period"
          @change="selectPeriod"
        >
          <option v-if="filters.sessionStart || filters.day || filters.fromMs" disabled value="custom">
            {{ filters.sessionStart ? 'Saved session' : filters.day ? 'Selected day' : 'Custom range' }}
          </option>
          <option v-for="[key, label] of periods" :key="key" :value="key">{{ label }}</option>
        </select>
        <select
          class="field"
          aria-label="Tank"
          :value="filters.tankKey ?? ''"
          @change="tank(($event.target as HTMLSelectElement).value)"
        >
          <option value="">All tanks</option>
          <option
            v-if="filters.tankKey && !review?.tanks.some((t) => t.key === filters.tankKey)"
            :value="filters.tankKey"
          >
            {{ filters.tankKey }}
          </option>
          <option v-for="t of review?.tanks" :key="t.key" :value="t.key">{{ t.name }}</option>
        </select>
        <button v-if="!library && review?.total && stats" class="action" @click="info = true">
          <Icon
            :name="stats.battles === review.total ? 'ok' : 'alert'"
            :class="stats.battles === review.total ? 'positive' : 'text-gold'"
          />
          {{ stats.battles }}/{{ review.total }} included · Details <Icon name="chev" class="w-3" />
        </button>
      </div>
    </header>
    <div v-if="activeFilters || filters.sessionStart" class="tools mb-2">
      <router-link v-if="filters.sessionStart" class="action" to="/">Back to last session</router-link>
      <template v-if="activeFilters">
        <b>{{ activeFilters }}</b>
        <button class="action" @click="choosePeriod(filters.period, true)">Clear filters ×</button>
      </template>
    </div>
    <div v-if="error" class="error-line" role="alert">
      {{ error }} <button class="btn" @click="refresh">Retry</button>
    </div>
    <div v-else-if="!review" class="dim" role="status">Reading your battles…</div>
    <template v-else-if="review.count">
      <SessionCard v-if="stats?.battles && !library" :review="review" :filters="filters" />
      <p v-else-if="library || review.count > 1" class="note">
        {{
          library
            ? 'Includes battles with unknown modes. Ratings require a known Random Battle and expected values.'
            : 'Waiting for results. Leave Hulldown running to recover missing statistics.'
        }}
      </p>
      <p v-if="!library && stats?.battles && !stats.rated" class="note mt-2">
        {{ review.expectedAt == null
          ? 'WN8 needs XVM values. Choose Sync WG data in the player menu when online.'
          : 'WN8 unavailable. No selected results match a tank with known XVM values.' }}
      </p>
      <p v-else-if="!library && stats?.rated && !review.reports.rated" class="note mt-2">
        WN8 lab needs a full Random Battle report with matching XVM values. Counter estimates cannot be simulated.
      </p>
      <div v-if="!library && stats && review.reports.battles !== review.total" class="tools note">
        <button class="action chosen" @click="info = true">
          {{ review.reports.battles }} full {{ review.reports.battles === 1 ? 'report' : 'reports' }} ·
          {{ review.combined.battles - review.reports.battles }} from counters ·
          {{ review.total - review.combined.battles }} unresolved <Icon name="chev" />
        </button>
      </div>
      <div class="grid gap-6 mt-4" :class="{ split: !library }">
        <div class="min-w-0">
          <BattleSpotlight
            v-if="!library && review.count === 1 && latest"
            :battle="latest"
            single
            latest
            @open="selected = $event"
          />
          <BattleChart
            v-if="
              !hidden && !library && review.count > 1 && review.chart.some((b) => b.result !== 'incomplete')
            "
            :review="review"
            :highlight="focused?.id ?? null"
            :evidence="evidence"
            @focus="highlight = $event"
            @open="selected = $event"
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
            @filter="toggleEarly"
            :highlight="focused?.id ?? null"
            :evidence="evidence"
            @open="selected = $event"
            @sort="changeSort"
            @focus="highlight = $event"
            @toggle="toggle"
            @page="load($event, undefined, true)"
          />
        </div>
        <div v-if="!library" class="rail" ref="training" tabindex="-1">
          <BattleSpotlight
            v-if="focused && review.count > 1"
            :battle="focused"
            :latest="focused.id === latest?.id"
            @open="selected = $event"
            @reset="highlight = null"
          />
          <NextBattle
            :historical="!!filters.sessionStart"
            :review="review"
            @open="selected = $event"
            @select="tank(filters.tankKey === $event ? '' : $event)"
          />
        </div>
      </div>
    </template>
    <section v-else-if="!scan.error" class="blank empty">
      <img src="../assets/ridge.svg" alt="" />
      <h3>{{ scan.scanning ? 'Reading your replays…' : 'No matching battles' }}</h3>
      <p>
        {{
          activeFilters || filters.tankKey
            ? 'Clear your filters or try a longer period.'
            : 'In World of Tanks, enable recording for all battles and finish a Random Battle.'
        }}
      </p>
      <div class="tools justify-center mt-4">
        <button
          v-if="filters.tankKey || activeFilters || filters.period !== 'last'"
          class="btn primary"
          @click="router.push('/')"
        >
          Last session
        </button>
        <button v-if="!library" class="btn" @click="choosePeriod('library')">Browse all modes</button>
        <router-link class="btn" to="/settings">Check replay folder</router-link>
        <button class="btn" :disabled="scan.scanning" @click="scan.scan()">Scan now</button>
      </div>
    </section>
    <PanelDialog
      v-if="info && review && stats"
      title="Details · What counts in this selection?"
      @close="info = false"
    >
      <div class="space-y-3">
        <SessionDetails v-if="stats.battles" :stats="stats" :full="review.reports.battles" />
        <p>
          Random Battles only. A gap of more than 30 minutes between starts separates sessions. Day filters use
          local time.
        </p>
        <p>
          <b>{{ number(review.reports.battles) }} full {{ review.reports.battles === 1 ? 'report' : 'reports' }}</b> from replays or the garage. These power
          training, comparisons and net credits.
        </p>
        <p>
          <b>{{ number(review.combined.battles - review.reports.battles) }} recovered</b> from tank counters.
          Group totals are included only if the entire group fits. Individual results may still show as pending.
        </p>
        <p>
          <b>{{ number(review.total - review.combined.battles) }} unresolved</b> and excluded from totals.
        </p>
        <p>
          <b>{{ number(stats.rated) }} rated.</b> WN8 uses totals for tanks with known expected values. Changes
          compare the last session with and without the latest battle in the filter when all reports are
          complete.
        </p>
        <p>
          {{
            review.expectedAt
              ? 'XVM values saved ' + date.format(review.expectedAt)
              : 'No XVM table saved yet. Sync public stats when online.'
          }}
        </p>
        <button class="btn primary" @click="reports">
          {{ filters.reportsOnly ? 'Include counters' : 'Use full reports only' }}
        </button>
      </div>
    </PanelDialog>
    <BattleDebriefModal v-if="selected" :battle="selected" @close="selected = null" />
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
.rail {
  min-width: 0;
}
.change {
  border-right: 1px solid var(--control);
  padding-right: 12px;
}
.split {
  grid-template-columns: minmax(0, 1fr) clamp(282px, 26vw, 392px);
  gap: clamp(16px, 2.1vw, 36px);
}
select {
  max-width: 180px;
  padding-inline: 10px;
}
.empty img {
  max-height: 230px;
  margin: 0 auto 28px;
}
@media (max-width: 1310px) {
  .filters {
    gap: 6px;
  }
  .change {
    font-size: 12px;
  }
  select {
    max-width: 140px;
  }
}
@media (max-width: 1150px) {
  .split {
    grid-template-columns: minmax(0, 1fr) 260px;
    gap: 14px;
  }
  .page-head {
    gap: 2px;
  }
  .page-head .tools:first-child {
    display: grid;
    gap: 0;
  }
  .page-head .tools {
    gap: 7px;
  }
  .page-head .note {
    font-size: 12px;
  }
}
@media (max-height: 800px) {
  .split {
    margin-top: 10px;
  }
}
@media (max-width: 860px) {
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
  .split .rail {
    grid-row: 1;
  }
}
</style>
