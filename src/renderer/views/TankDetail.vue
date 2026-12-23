<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { TankAdvice, ReplayTankStat, TankDetails } from '../../shared/types';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { friendlyWgError } from '../../shared/utils/wgErrors';
import { getWrColor } from '../../shared/utils/wn8';
import { DAY } from '../../shared/utils/time';
import TankMetrics from '../components/TankMetrics.vue';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { useTanksStore } from '../stores/tanks';
import { TANK_TYPE_LABELS, tankTypeIcon, masteryLabel } from '../utils/tankDisplay';
import { formatMetric, nationName, tankHistory, tankPeriod, tankPeriodLabel, tankPeriods } from '../utils/tankMetrics';
import { date, clock } from '../utils/format';

const props = defineProps<{ id: string }>();
const store = useTanksStore();
const details = ref<TankDetails | null>(null);
const route = useRoute();
const router = useRouter();
const period = computed({
  get: () => tankPeriod(route.query.days),
  set: days => { void router.replace({ query: { ...route.query, days } }); },
});
const periodLabel = computed(() => tankPeriodLabel(period.value));
const reports = shallowRef<ReplayTankStat[]>([]);
const tank = computed(() => details.value ?? store.tankList.find(t => t.tankId === Number(props.id)));
const variants = computed(() => reports.value.filter(t => t.tankId === Number(props.id)));
const selectedKey = computed({
  get: () => typeof route.query.variant === 'string' ? route.query.variant : '',
  set: variant => { void router.replace({ query: { ...route.query, variant: variant || undefined } }); },
});
const recent = computed(() => (selectedKey.value
  ? variants.value.find(t => t.tankKey === selectedKey.value)
  : variants.value[0]) ?? null);
const title = computed(() => tank.value?.name ?? recent.value?.tankName ?? 'Tank details');
const loading = ref(false);
const localLoading = ref(false);
const mapLoading = ref(false);
const error = ref('');
const replayError = ref('');
const tipsError = ref('');
const mapsError = ref('');
const maps = ref<Awaited<ReturnType<Window['api']['getTankMapStats']>>>([]);
const tips = ref<TankAdvice | null>(null);
const tab = ref<'stats' | 'maps'>('stats');
const archive = shallowRef<TankAdvice | null>(null);
const archiveError = ref('');
const history = computed(() => tankHistory(recent.value?.tankKey ?? '', period.value));
const timestamp = (time: number) => `${date.format(time)} · ${clock.format(time)}`;
let request = 0;
let localRequest = 0;

// Saved advice is local and can outlive all WG data. The account-scoped
// router view unmounts on a player switch, cancelling this watcher too.
watch(() => props.id, async (id, _, cleanup) => {
  let stale = false;
  cleanup(() => { stale = true; });
  archive.value = null;
  archiveError.value = '';
  try {
    const saved = await window.api.getSavedTankTips(Number(id));
    if (!stale) archive.value = saved;
  } catch {
    if (!stale) archiveError.value = 'Could not read saved advice.';
  }
}, { immediate: true });

async function loadDetails() {
  const token = ++request;
  loading.value = true;
  error.value = '';
  try {
    const next = await window.api.getTankDetails(Number(props.id));
    if (token !== request) return;
    details.value = next;
    if (!next.stale) {
      const index = store.tankList.findIndex(t => t.tankId === next.tankId);
      if (index >= 0) store.tankList[index] = next;
    }
  } catch (e) {
    if (token === request) error.value = friendlyWgError(e, 'Could not load career results');
  } finally {
    if (token === request) loading.value = false;
  }
}

async function loadReplays() {
  const token = ++localRequest;
  const id = Number(props.id);
  localLoading.value = true;
  replayError.value = tipsError.value = '';
  const [results, advice] = await Promise.allSettled([
    window.api.getTankRecentStats(period.value * DAY),
    window.api.getLocalTankTips(id),
  ]);
  if (token !== localRequest) return;
  if (advice.status === 'fulfilled') tips.value = advice.value;
  else tipsError.value = 'Could not load local practice tips.';
  if (results.status === 'fulfilled') {
    reports.value = results.value;
  } else {
    replayError.value = 'Could not load recent reports.';
  }
  if (token === localRequest) localLoading.value = false;
}

watch(recent, async (current, previous, cleanup) => {
  let stale = false;
  cleanup(() => { stale = true; });
  if (previous?.tankKey !== current?.tankKey) maps.value = [];
  mapsError.value = '';
  mapLoading.value = !!current;
  if (!current) return;
  try {
    const data = await window.api.getTankMapStats(current.tankName, current.tankKey, period.value * DAY);
    if (!stale) maps.value = data;
  } catch {
    if (!stale) mapsError.value = 'Could not load map results.';
  } finally {
    if (!stale) mapLoading.value = false;
  }
});

async function refresh() {
  const id = props.id;
  await store.fetchTankList(true);
  if (route.path === '/tanks/' + id) void loadReplays();
}

// Global WG sync replaces the list. Invalidate older detail requests immediately,
// then read metadata from the newly warmed cache. A reset must stay empty.
watch(() => store.tankList, list => {
  request++;
  details.value = null;
  loading.value = false;
  error.value = '';
  if (list.some(t => t.tankId === Number(props.id))) void loadDetails();
});
useBattlesInvalidation(loadReplays);
onBeforeUnmount(() => {
  request++;
  localRequest++;
});
watch([() => props.id, period], ([id], [previous]) => {
  reports.value = [];
  maps.value = [];
  if (id !== previous) {
    details.value = null;
    tips.value = null;
    tab.value = 'stats';
    void loadDetails();
  }
  void loadReplays();
}, { immediate: true });
</script>

<template>
  <div class="page detail">
    <div class="page-head">
      <div>
        <h2>{{ title }}</h2>
        <p v-if="tank" class="identity">
          <img v-if="tankTypeIcon(tank.type)" :src="tankTypeIcon(tank.type, tank.isPremium)" alt="" />
          Tier {{ tank.tier || '—' }} · {{ TANK_TYPE_LABELS[tank.type] ?? tank.type }} · {{ nationName(tank.nation) }}
          <span v-if="tank.isPremium" class="text-gold">Premium</span>
        </p>
      </div>
      <div class="tools">
        <RouterLink class="action" to="/tanks">All tanks</RouterLink>
        <button class="btn" :disabled="store.loading || loading || localLoading" @click="refresh">
          {{ store.loading || loading || localLoading ? 'Loading…' : 'Refresh' }}
        </button>
        <RouterLink v-if="tank" class="btn primary" :to="{ path: '/compare', query: { a: id } }">Compare WG careers</RouterLink>
      </div>
    </div>

    <p v-if="error || store.error || details?.stale" role="alert" class="error-line">
      {{ error || store.error || 'Wargaming is unavailable.' }} {{ tank ? 'Showing the last available career results.' : '' }}
    </p>
    <p v-if="replayError" role="alert" class="error-line">{{ replayError }}</p>

    <div class="layout">
      <section>
        <div class="spread">
          <div class="tabs">
            <button :aria-pressed="tab === 'stats'" @click="tab = 'stats'">Performance</button>
            <button :aria-pressed="tab === 'maps'" @click="tab = 'maps'">Maps</button>
          </div>
          <select v-model="period" class="field" aria-label="Local report period">
            <option v-for="days in tankPeriods" :key="days" :value="days">{{ tankPeriodLabel(days) }}</option>
          </select>
          <RouterLink v-if="recent" class="action" :to="history">Review {{ recent.battles }} {{ recent.battles === 1 ? 'battle' : 'battles' }} →</RouterLink>
        </div>
        <label v-if="selectedKey || variants.length > 1" class="tools my-2">
          Replay variant
          <select v-model="selectedKey" class="field">
            <option value="">Most played in period</option>
            <option v-if="selectedKey && !recent" :value="selectedKey">{{ selectedKey }} · {{ localLoading ? '…' : '0' }}</option>
            <option v-for="v of variants" :key="v.tankKey" :value="v.tankKey">{{ v.tankKey }} · {{ v.battles }}</option>
          </select>
        </label>
        <template v-if="tab === 'stats'">
          <p class="note my-3">
            {{ periodLabel }} · Full local Random Battle reports. Career results from Wargaming
            <template v-if="details?.updatedAt"> · {{ timestamp(details.updatedAt) }}</template>
          </p>
          <p v-if="!recent && !localLoading && !replayError" class="note mb-3">No full local reports for this {{ selectedKey ? 'variant' : 'tank' }} in the selected period.</p>
          <TankMetrics v-if="tank || recent" :left="recent" :right="tank ?? null" :left-label="'Local · ' + periodLabel" right-label="WG career" />
          <p v-else-if="loading || localLoading" class="blank" role="status">Loading results…</p>
          <p v-if="recent" class="note my-3">
            {{ periodLabel }} · Net credits <b>{{ formatMetric('netCredits', recent.netCredits) }}</b>
            · Best mastery <b>{{ masteryLabel(recent.bestMastery) || 'None' }}</b>
          </p>
        </template>

        <template v-else>
          <p class="note my-3">{{ periodLabel }} · 10 most played maps with at least 2 full local Random Battle reports each.</p>
          <p v-if="mapsError" class="error-line" role="alert">{{ mapsError }}</p>
          <table v-if="maps.length" class="data-table">
            <thead>
              <tr><th>Map</th><th>Battles</th><th>Win rate</th><th>Avg damage</th></tr>
            </thead>
            <tbody>
              <tr v-for="map in maps" :key="map.mapName">
                <td><RouterLink v-if="recent" class="hover:text-gold" :to="{path:'/',query:{...history.query,map:map.mapName}}">{{ normalizeMapName(map.mapName) }} →</RouterLink><span v-else>{{ normalizeMapName(map.mapName) }}</span></td>
                <td>{{ map.battles }}</td>
                <td><span class="rating" :style="{ '--rating': getWrColor(map.winRate) }">{{ formatMetric('winRate', map.winRate) }}</span></td>
                <td>{{ formatMetric('avgDamage', map.avgDamage) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-else-if="!mapsError && !replayError" class="blank" role="status">{{ localLoading || mapLoading ? 'Loading maps…' : 'No map has two reports yet.' }}</p>
        </template>
      </section>

      <aside class="practice">
        <h3 class="eyebrow">Practice</h3>
        <p class="note my-2">Up to 20 latest local reports · all dates</p>
        <p v-if="tipsError" role="alert" class="error-line">{{ tipsError }}</p>
        <template v-if="tips">
          <p class="summary">{{ tips.summary }}</p>
          <h4>Next battles</h4>
          <ol>
            <li v-for="(tip, i) of tips.tips" :key="i">{{ tip }}</li>
          </ol>
          <template v-if="tips.weaknesses.length">
            <h4>What to watch</h4>
            <p v-for="item of tips.weaknesses" :key="item">{{ item }}</p>
          </template>
          <template v-if="tips.strengths.length">
            <h4>Highlights</h4>
            <p v-for="item of tips.strengths" :key="item">{{ item }}</p>
          </template>
        </template>
        <p v-else-if="!tipsError" role="status">
          {{ localLoading ? 'Checking local reports…' : 'Finish a random battle in this tank and save its replay for a practice drill.' }}
        </p>
        <p v-if="archiveError" role="alert" class="error-line">{{ archiveError }}</p>
        <details v-if="archive">
          <summary>Saved advice · {{ timestamp(archive.generatedAt) }}</summary>
          <p>{{ archive.summary }}</p>
          <ul class="list-disc ml-4">
            <li v-for="(item, i) of [...archive.strengths, ...archive.weaknesses, ...archive.tips]" :key="i">{{ item }}</li>
          </ul>
        </details>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.page.detail { max-width: 1420px; }
.identity { margin-top: .5rem; display: flex; align-items: center; gap: .6rem; color: var(--muted); }
.identity img { width: 22px; height: 22px; object-fit: contain; }
.layout { display: grid; grid-template-columns: minmax(0, 1fr) clamp(290px, 30%, 380px); gap: 2rem; align-items: start; }
.layout section { min-width: 0; }
.practice { border-top: 3px solid var(--gold); padding: 1.15rem 1.25rem 1.4rem; background: var(--card); overflow-wrap: anywhere; }
.summary { font-weight: bold; }
.practice h4 { margin: 1.25rem 0 .4rem; color: var(--muted); letter-spacing: .03em; text-transform: uppercase; font: 800 1rem var(--display); }
.practice ol { counter-reset: drill; }
.practice ol li { display: flex; gap: .7rem; font-weight: bold; margin-bottom: .85rem; }
.practice ol li::before { flex-shrink: 0; counter-increment: drill; content: counter(drill, decimal-leading-zero); font: 800 1.45rem/1 var(--display); color: var(--gold); }
.practice p + p { margin-top: .45rem; }
.practice details { margin-top: 1.2rem; border-top: 1px solid var(--line); padding-top: 1rem; }
.practice summary { color: var(--gold); font-weight: bold; cursor: pointer; margin-bottom: .75rem; }
@media (max-width: 950px) {
  .layout { grid-template-columns: 1fr; gap: 1.2rem; }
}
</style>
