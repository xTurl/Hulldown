<script setup lang="ts">
import { computed, nextTick, onActivated, onMounted, ref, shallowRef, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import type { ReplayTankStat, Tank, TankComparison } from '../../shared/types';
import { getWn8Color, getWrColor } from '../../shared/utils/wn8';
import { DAY } from '../../shared/utils/time';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { useTanksStore } from '../stores/tanks';
import { TANK_TYPE_LABELS, masteryLabel, tankTypeIcon } from '../utils/tankDisplay';
import { assistedRating } from '../utils/format';
import {
  compareValues, formatMetric, metricNames, MIN_DAMAGE_DROP, MIN_DAMAGE_DROP_PERCENT,
  MIN_PRACTICE_BATTLES, nationName, nations, practiceDrop, searchKey, tankHistory, tankMetrics,
  tankPeriodLabel, tankPeriods, tankWindow, vehicleNames, type TankPeriod,
} from '../utils/tankMetrics';

const store = useTanksStore();
const modes = ['Career', 'Recent', 'Damage drops'] as const;
type Mode = typeof modes[number];
const mode = ref<Mode>('Career');
const period = ref<TankPeriod>(30);
const dropsOnly = computed(() => mode.value === 'Damage drops');
const periods = computed(() => tankPeriods.filter(days => days || !dropsOnly.value));
const recent = shallowRef<ReplayTankStat[]>([]);
const comparisons = shallowRef<TankComparison[]>([]);
const localLoading = ref(false);
const localError = ref('');
const busy = computed(() => mode.value === 'Career' ? store.loading : localLoading.value);
const search = ref('');
const tier = ref<number | ''>('');
const type = ref('');
const nation = ref('');
const hasFilters = computed(() => !!(search.value || tier.value || type.value || nation.value));
const resetFilters = () => {
  search.value = type.value = nation.value = '';
  tier.value = '';
};

const columnLabels = {
  ...metricNames, name: 'Tank', earlierDamage: 'Earlier avg', damageDelta: 'Damage Δ',
  assistDelta: 'Assist Δ', survivalDelta: 'Survival Δ', earlierBattles: 'Earlier battles',
};
type Column = keyof typeof columnLabels;
const columns: Record<Mode, Column[]> = {
  Career: ['name', 'battles', 'winRate', 'wn8', 'wnx', 'avgDamage', 'avgAssist', 'survivalRate'],
  Recent: ['name', 'battles', 'winRate', 'wn8', 'wnx', 'avgDamage', 'avgAssist', 'netCredits', 'bestMastery'],
  'Damage drops': ['name', 'battles', 'avgDamage', 'earlierBattles', 'earlierDamage', 'damageDelta', 'assistDelta', 'survivalDelta'],
};
const sortBy = ref<Column>('battles');
const ascending = ref(false);
function sort(key: Column) {
  ascending.value = sortBy.value === key ? !ascending.value : key === 'name' || key === 'damageDelta';
  sortBy.value = key;
}

let request = 0;
async function loadLocal() {
  const token = ++request;
  if (mode.value === 'Career') return;
  localLoading.value = true;
  localError.value = '';
  try {
    const [stats, review] = await Promise.all([
      window.api.getTankRecentStats(period.value * DAY),
      dropsOnly.value ? window.api.getSessionReview({ ...tankWindow(period.value), reportsOnly: true, limit: 1 }) : null,
    ]);
    if (token !== request) return;
    recent.value = stats;
    comparisons.value = review?.comparisons ?? [];
  } catch {
    if (token === request) localError.value = 'Could not load local battle reports.';
  } finally {
    if (token === request) localLoading.value = false;
  }
}

function refresh() {
  if (mode.value === 'Career') void store.fetchTankList(true);
  else void loadLocal();
}

watch(mode, () => {
  // An all-time sample leaves no earlier battles to compare against.
  if (dropsOnly.value && !period.value) period.value = 30;
});
watch([mode, period], () => {
  recent.value = [];
  comparisons.value = [];
  localError.value = '';
  sortBy.value = dropsOnly.value ? 'damageDelta' : 'battles';
  ascending.value = dropsOnly.value;
  void loadLocal();
});
useBattlesInvalidation(loadLocal);
onMounted(() => {
  if (!store.tankList.length && !store.loading) void store.fetchTankList();
});

function rowFor(data: Tank | ReplayTankStat, tank?: Tank, drop?: ReturnType<typeof practiceDrop>) {
  const key = 'tankKey' in data ? data.tankKey : '';
  return {
    key, tank, tankId: tank?.tankId ?? data.tankId, id: key || String(data.tankId),
    values: {
      name: tank?.name ?? ('tankName' in data ? data.tankName : data.name),
      ...tankMetrics(data), ...drop,
    },
  };
}
type Row = ReturnType<typeof rowFor>;
const rows = computed(() => {
  if (mode.value === 'Career') return store.tankList.map(t => rowFor(t, t));
  const byId = new Map(store.tankList.map(t => [t.tankId, t]));
  const drops = new Map(comparisons.value.map(c => [c.key, practiceDrop(c)]));
  return recent.value.flatMap(t => {
    const drop = drops.get(t.tankKey);
    if (dropsOnly.value && !drop) return [];
    // Conflicting vehicle IDs deliberately arrive without a tankId.
    return [rowFor(t, t.tankId ? byId.get(t.tankId) : undefined, drop)];
  });
});

const tiers = computed(() => Array.from(new Set(rows.value.map(r => r.tank?.tier ?? 0)))
  .filter(t => t > 0).sort((a, b) => a - b));
const countries = computed(() => Array.from(new Set(rows.value.map(r => r.tank?.nation ?? '')))
  .filter(Boolean).sort((a, b) => vehicleNames.compare(nationName(a), nationName(b))));
const classRows = computed(() => {
  const query = searchKey(search.value);
  return rows.value.filter(r => (!query || searchKey(r.values.name).includes(query))
    && (!tier.value || r.tank?.tier === tier.value) && (!nation.value || r.tank?.nation === nation.value));
});
const classes = computed(() => {
  const totals = new Map(['', ...Object.keys(TANK_TYPE_LABELS)].map(key => [key, 0]));
  for (const { tank, values } of classRows.value) {
    totals.set('', totals.get('')! + values.battles);
    const key = tank?.type || 'unknown';
    totals.set(key, (totals.get(key) ?? 0) + values.battles);
  }
  return Array.from(totals, ([key, count]) => ({
    key, count, label: key ? TANK_TYPE_LABELS[key] ?? 'Other' : 'All classes',
    share: count / (totals.get('') || 1) * 100,
  }));
});
const filtered = computed(() => {
  const key = sortBy.value;
  return classRows.value.filter(r => !type.value || (r.tank?.type || 'unknown') === type.value)
    .sort((a, b) => compareValues(a.values[key] ?? null, b.values[key] ?? null, ascending.value) ||
      vehicleNames.compare(a.values.name, b.values.name));
});
const peakDamage = computed(() => filtered.value.reduce((max, row) => Math.max(max, row.values.avgDamage), 1));

const page = ref(1);
const pageSize = 50;
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)));
const start = computed(() => (page.value - 1) * pageSize);
const visible = computed(() => filtered.value.slice(start.value, start.value + pageSize));
const scroller = ref<HTMLElement | null>(null);
watch(pageCount, max => { if (page.value > max) page.value = max; });
watch([mode, period, search, tier, type, nation, sortBy, ascending], () => {
  page.value = 1;
  scroller.value?.scrollTo(0, 0);
});
watch(page, () => scroller.value?.scrollTo(0, 0));

let restore: HTMLElement | null = null;
onBeforeRouteLeave(() => {
  const active = document.activeElement;
  restore = active instanceof HTMLElement && scroller.value?.contains(active) ? active : null;
});
onActivated(() => {
  nextTick(() => {
    restore?.focus({ preventScroll: true });
    restore?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    restore = null;
  });
});

function details(row: Row) {
  if (!row.tankId) return tankHistory(row.key, period.value);
  return {
    path: '/tanks/' + row.tankId,
    query: row.key ? { variant: row.key, days: period.value } : {},
  };
}

function value(row: Row, key: Column) {
  const v = row.values[key];
  if (typeof v !== 'number') return v ?? '—';
  switch (key) {
    case 'name': return row.values.name;
    case 'bestMastery': return masteryLabel(v) || '—';
    case 'damageDelta': case 'assistDelta': return formatMetric('avgDamage', v, true);
    case 'survivalDelta': return formatMetric('survivalRate', v, true);
    case 'earlierDamage': case 'earlierBattles': return v.toLocaleString('en-US');
    default: return formatMetric(key, v);
  }
}

function rating(row: Row, key: Column) {
  const v = row.values[key];
  if (v == null) return;
  if (key === 'winRate') return getWrColor(Number(v));
  if (key === 'wn8' || key === 'wnx') return getWn8Color(Number(v));
}
</script>

<template>
  <div class="page collection">
    <div class="page-head">
      <div class="tools">
        <h2>Tanks</h2>
        <div class="tabs">
          <button v-for="name of modes" :key="name" :aria-pressed="mode === name" @click="mode = name">{{ name }}</button>
        </div>
      </div>
      <div class="tools">
        <button class="btn" :disabled="busy" @click="refresh">{{ busy ? 'Loading…' : 'Refresh' }}</button>
        <RouterLink class="btn primary" to="/compare">Compare WG careers</RouterLink>
      </div>
    </div>

    <p v-if="mode === 'Career'" class="note">Career results from Wargaming · Class bars show the share of battles played.</p>
    <p v-else-if="mode === 'Recent'" class="note">Complete local random battle reports · Net credits show the total for the selected period.</p>
    <p v-else class="note">
      Average damage down by at least {{ MIN_DAMAGE_DROP }} and {{ MIN_DAMAGE_DROP_PERCENT }}% vs. up to 30 earlier battles.
      At least {{ MIN_PRACTICE_BATTLES }} full reports per sample. Δ = recent − earlier, pp = percentage points.
    </p>

    <div v-if="rows.length" class="classes" role="group" aria-label="Battles by tank class">
      <button v-for="item of classes" :key="item.key" :aria-pressed="type === item.key"
        :disabled="!!item.key && !item.count && item.key !== type" @click="type = type === item.key ? '' : item.key">
        <img v-if="tankTypeIcon(item.key)" :src="tankTypeIcon(item.key, type === item.key)" alt="" />
        <span>{{ item.label }}<small>{{ formatMetric('battles', item.count) }} {{ item.count === 1 ? 'battle' : 'battles' }}</small></span>
        <i :style="{ width: item.share + '%' }" aria-hidden="true" />
      </button>
    </div>

    <div class="tools filters">
      <input v-model="search" class="field" type="search" placeholder="Search tanks" aria-label="Search tanks" />
      <select v-if="mode !== 'Career'" v-model="period" class="field" aria-label="Report period">
        <option v-for="days in periods" :key="days" :value="days">{{ tankPeriodLabel(days) }}</option>
      </select>
      <select v-model="tier" class="field" aria-label="Tier">
        <option value="">All tiers</option>
        <option v-if="tier && !tiers.includes(tier)" :value="tier">Tier {{ tier }}</option>
        <option v-for="t of tiers" :key="t" :value="t">Tier {{ t }}</option>
      </select>
      <select v-model="nation" class="field" aria-label="Nation">
        <option value="">All nations</option>
        <option v-if="nation && !countries.includes(nation)" :value="nation">{{ nationName(nation) }}</option>
        <option v-for="code of countries" :key="code" :value="code">{{ nationName(code) }}</option>
      </select>
      <button v-if="hasFilters && filtered.length" class="action" @click="resetFilters">Clear filters</button>
      <div v-if="filtered.length" class="tools pages">
        <span class="note" role="status">{{ start + 1 }}–{{ start + visible.length }} of {{ filtered.length }}</span>
        <template v-if="pageCount > 1">
          <button class="btn" aria-label="Previous page" :disabled="page === 1" @click="page--">‹</button>
          <select v-model="page" class="field" aria-label="Page">
            <option v-for="p in pageCount" :key="p" :value="p">{{ p }} / {{ pageCount }}</option>
          </select>
          <button class="btn" aria-label="Next page" :disabled="page === pageCount" @click="page++">›</button>
        </template>
      </div>
    </div>
    <p v-if="store.error && mode === 'Career'" role="alert" class="error-line">{{ store.error }}</p>
    <p v-if="localError" role="alert" class="error-line">{{ localError }}</p>

    <div v-if="visible.length" ref="scroller" class="table-wrap">
      <table class="data-table" :aria-label="mode + ' tanks'">
        <thead>
          <tr>
            <th v-for="key of columns[mode]" :key="key" scope="col"
              :aria-sort="sortBy === key ? ascending ? 'ascending' : 'descending' : undefined">
              <button :title="key === 'wnx' ? assistedRating : undefined" @click="sort(key)">
                {{ columnLabels[key] }}
                <svg v-if="key === sortBy" :class="{ up: ascending }" class="caret" viewBox="0 0 12 10" width="12" height="10" aria-hidden="true">
                  <path fill="currentColor" d="M1 2h10L6 8z" />
                </svg>
              </button>
            </th>
            <th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row of visible" :key="row.id">
            <td v-for="key of columns[mode]" :key="key">
              <RouterLink v-if="key === 'name'" class="vehicle" :to="details(row)">
                <template v-if="row.tank">
                  <img v-if="tankTypeIcon(row.tank.type)" :src="tankTypeIcon(row.tank.type, row.tank.isPremium)" :alt="TANK_TYPE_LABELS[row.tank.type]" />
                  <small :title="nationName(row.tank.nation)">{{ nations[row.tank.nation] ?? '—' }}</small>
                  <span class="tier" :aria-label="'Tier ' + row.tank.tier">{{ row.tank.tier || '—' }}</span>
                </template>
                {{ row.values.name }}
              </RouterLink>
              <span v-else-if="key === 'avgDamage'" class="damage">
                <i class="damage-meter" aria-hidden="true">
                  <i :style="{ width: row.values.avgDamage / peakDamage * 100 + '%' }" />
                </i>
                <span>{{ value(row, key) }}</span>
              </span>
              <span v-else :class="{
                rating: rating(row, key), positive: key === 'netCredits' && Number(row.values[key]) > 0,
                negative: key === 'damageDelta' || (key === 'netCredits' && Number(row.values[key]) < 0),
                'text-gold': key === 'bestMastery' && row.values[key] === 4,
              }" :style="{ '--rating': rating(row, key) }">{{ value(row, key) }}</span>
            </td>
            <td class="actions">
              <RouterLink v-if="row.key" class="action" :to="tankHistory(row.key, period)"
                :aria-label="'Review battles in ' + row.values.name">
                {{ dropsOnly ? 'Review →' : 'Battles' }}
              </RouterLink>
              <RouterLink v-if="row.tank" class="action" :to="{ path: '/compare', query: { a: row.tank.tankId } }"
                :aria-label="'Compare WG career for ' + row.values.name" :title="'Compare WG career for ' + row.values.name">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <path d="M12 2v20M3 7h5v10H3zM16 5h5v14h-5z" />
                </svg>
              </RouterLink>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else-if="busy" class="blank" role="status">Loading tanks…</div>
    <div v-else-if="hasFilters && rows.length" class="blank">
      <h3>No matching tanks</h3>
      <button class="btn" @click="resetFilters">Clear filters</button>
    </div>
    <div v-else-if="dropsOnly && !localError" class="blank">
      <h3>No drops to review</h3>
      <p>Check recent results or play more battles to build a comparison.</p>
      <button class="btn mt-3" @click="mode = 'Recent'">Recent results</button>
    </div>
    <p v-else-if="mode === 'Recent' && !localError" class="blank">No complete local reports for this period. Try a longer period or check your replay folder in <RouterLink class="text-gold" to="/settings">Settings</RouterLink>.</p>
    <p v-else-if="mode === 'Career' && !store.error" class="blank">No WG career data loaded. Refresh when online, or choose Recent for local reports.</p>
  </div>
</template>

<style scoped>
.collection { display: flex; flex-direction: column; height: 100%; min-height: 490px; padding-bottom: 1rem; }
.collection .page-head { margin-bottom: .5rem; }
.collection h2 { margin-right: 1rem; }
.classes { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 5px; margin-top: 1rem; }
.classes button { position: relative; display: flex; align-items: center; gap: .55rem; background: var(--card); padding: .7rem .95rem .85rem; text-align: left; font-weight: 700; }
.classes button:hover, .classes button[aria-pressed=true] { color: var(--gold); background: var(--gold-bg); }
.classes button[aria-pressed=true] i { background: var(--gold); }
.classes button:first-child { padding-left: 1.15rem; }
.classes button:first-child span { font-weight: 700; }
.classes img { width: 28px; height: 28px; object-fit: contain; }
.classes small { display: block; font-size: .82rem; font-weight: 400; color: var(--muted); }
.classes i { position: absolute; bottom: 0; left: 0; height: 3px; background: var(--bar); }
.filters { margin: 1rem 0; gap: 8px; }
.filters input { width: clamp(150px, 18vw, 270px); }
.pages { margin-left: auto; gap: 6px; }
.pages button { width: 42px; font-size: 1.5rem; }
.pages .note { margin-right: 6px; }
.table-wrap { overflow: auto; min-height: 160px; scroll-padding-top: 48px; }
.table-wrap .data-table th { padding-block: 0; }
.caret { display: inline-block; margin-left: 2px; }
.caret.up { transform: rotate(180deg); }
.vehicle { display: flex; align-items: center; gap: .5rem; min-height: 42px; font-weight: 700; }
.vehicle:hover { color: var(--gold); text-decoration: underline; text-underline-offset: .2em; }
.vehicle small { font-size: .75rem; width: 2.2rem; color: var(--muted); }
.vehicle img { width: 23px; height: 23px; object-fit: contain; }
.tier { width: 1.6rem; color: var(--muted); }
.actions { width: 3rem; }
.actions a { min-width: 42px; vertical-align: middle; }
.damage { display: flex; align-items: center; justify-content: flex-end; gap: .6rem; }
.damage-meter { display: block; width: clamp(42px, 5vw, 95px); background: var(--sub); height: 5px; }
.damage-meter i { display: block; background: var(--bar); height: 100%; }
.damage > span { min-width: 5ch; }
@media (max-width: 1300px) {
  .damage-meter { display: none; }
}
@media (max-width: 1190px) {
  .classes button { padding: .55rem .5rem .7rem; font-size: 13px; gap: .35rem; }
  .classes img { width: 21px; height: 21px; }
  .classes small { font-size: 12px; }
}
@media (max-width: 980px), (max-height: 670px) {
  .classes img { display: none; }
  .classes { margin-top: .5rem; }
  .filters { margin: .55rem 0; }
  .filters .field { padding-inline: .5rem; }
  .collection { min-height: 540px; }
}
@media (max-width: 780px) {
  .classes { grid-auto-flow: row; grid-template-columns: repeat(3, 1fr); }
  .collection { min-height: 680px; }
}
</style>
