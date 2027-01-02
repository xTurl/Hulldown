<script setup lang="ts">
import NationFlag from '../components/NationFlag.vue';
import MasteryBadge from '../components/MasteryBadge.vue';
import TankTier from '../components/TankTier.vue';
import { romanTier } from '../../shared/utils/vehicles';
import { useWgAccount } from '../stores/wgAccount';
import WnxValue from '../components/WnxValue.vue';
import { uiEvent } from '../diagnostics';
import { locale } from '../i18n';
import Icon from '../components/Icon.vue';
import { computed, nextTick, onActivated, onMounted, ref, shallowRef, watch } from 'vue';
import { onBeforeRouteLeave, useRouter } from 'vue-router';
import { fieldVehicles } from '../data/field-vehicles';
import TankPicker from '../components/TankPicker.vue';
import TankProfile from '../components/TankProfile.vue';
import type { ReplayTankStat, Tank, TankComparison } from '../../shared/types';
import { getWn8Color, getWrColor } from '../../shared/utils/wn8';
import { DAY } from '../../shared/utils/time';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { useTankPresentation } from '../stores/tankPresentation';
import { useTankThumbnails } from '../composables/useTankThumbnails';
import { useTanksStore } from '../stores/tanks';
import { TANK_TYPE_LABELS, tankTypeIcon } from '../utils/tankDisplay';
import { wnxDescription } from '../utils/format';
import {
  comparableDamage, compareValues, formatMetric, metricNames, MIN_DAMAGE_DROP, MIN_DAMAGE_DROP_PERCENT,
  MIN_PRACTICE_BATTLES, nationName, practiceDrop, searchKey, tankHistory, tankMetrics,
  tankPeriodLabel, tankPeriods, tankWindow, vehicleNames, type TankPeriod,
} from '../utils/tankMetrics';

const store = useTanksStore();
const models = useTankPresentation();
const wg = useWgAccount();
const owned = ref(false);
watch(() => wg.garage, garage => { if (!garage) owned.value = false; });
const router = useRouter();

function openGuide(tab: 'setup' | 'fm', tank: { tankId: number } | null) {
  if (tank) void router.push({ path: '/tanks/' + tank.tankId, query: { tab } });
}

const modes = ['Career', 'Recent', 'Damage drops'] as const;
type Mode = typeof modes[number];
const mode = ref<Mode>('Career');
const period = ref<TankPeriod>(30);
const dropsOnly = computed(() => mode.value === 'Damage drops');
const periods = computed(() => tankPeriods.filter(days => days || !dropsOnly.value));
const recent = shallowRef<ReplayTankStat[]>([]);
const guideTanks = computed(() => {
  const keys = new Map(store.tankList.map(t => [t.tankId, t.imageKey]));
  for (const t of recent.value) if (t.tankId && !keys.get(t.tankId)) keys.set(t.tankId, t.tankKey);
  return fieldVehicles.map(t => ({ ...t, imageKey: keys.get(t.tankId) }));
});
const comparisons = shallowRef<TankComparison[]>([]);
const localLoading = ref(false);
const localError = ref('');
const busy = computed(() => mode.value === 'Career' ? store.loading : localLoading.value);
const search = ref('');
const tier = ref<number | ''>('');
const type = ref('');
const nation = ref('');
const hasFilters = computed(() => !!(owned.value || search.value || tier.value || type.value || nation.value));
const resetFilters = () => {
  search.value = type.value = nation.value = '';
  tier.value = '';
  owned.value = false;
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
    uiEvent('tank-view', stats.length ? 'ok' : 'empty', { count: stats.length, full: true });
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
  const tankId = tank?.tankId ?? data.tankId;
  const model = models.vehicle(key, tankId);
  const type = tank?.type && tank.type !== 'unknown' ? tank.type : model?.type;
  return {
    type, tier: tank?.tier || models.tier(key, tankId), nation: tank?.nation || model?.key.split('-')[0],
    key, tank, wnxRated: 'wnxRated' in data ? data.wnxRated : undefined, wnxFallback: data.wnxFallback, tankId, id: key || String(data.tankId),
    values: {
      name: tank?.name ?? ('tankName' in data ? data.tankName : data.name),
      ...tankMetrics(data), ...drop,
    },
  };
}
type Row = ReturnType<typeof rowFor>;
const candidates = computed(() => {
  if (mode.value === 'Career') return store.tankList.map(t => rowFor(t, t));
  const byId = new Map(store.tankList.map(t => [t.tankId, t]));
  const drops = new Map(comparisons.value.map(c => [c.key, practiceDrop(c)]));
  // Conflicting vehicle IDs deliberately arrive without a tankId.
  return recent.value.map(t => rowFor(t, t.tankId ? byId.get(t.tankId) : undefined, drops.get(t.tankKey)));
});
const rows = computed(() => dropsOnly.value
  ? candidates.value.filter(r => r.values.damageDelta != null) : candidates.value);
const matches = (r: Row) => (!owned.value || !wg.garage || wg.garage.has(r.tankId ?? 0))
  && (!search.value || searchKey(r.values.name).includes(searchKey(search.value)))
  && (!tier.value || r.tier === tier.value) && (!nation.value || r.nation === nation.value);
const matchesType = (r: Row) => !type.value || (r.type || 'unknown') === type.value;
const coverage = computed(() => {
  const eligible = new Set(comparisons.value.filter(comparableDamage).map(c => c.key));
  const selected = candidates.value.filter(r => matches(r) && matchesType(r));
  return { total: selected.length, compared: selected.filter(r => eligible.has(r.key)).length };
});

const tiers = computed(() => Array.from(new Set(candidates.value.map(r => r.tier ?? 0)))
  .filter(t => t > 0).sort((a, b) => a - b));
const countries = computed(() => Array.from(new Set(candidates.value.map(r => r.nation ?? '')))
  .filter(Boolean).sort((a, b) => vehicleNames.compare(nationName(a), nationName(b))));
const classRows = computed(() => candidates.value.filter(matches));
const classes = computed(() => {
  const totals = new Map(['', ...Object.keys(TANK_TYPE_LABELS)].map(key => [key, 0]));
  for (const { type, values } of classRows.value) {
    totals.set('', totals.get('')! + values.battles);
    const key = type || 'unknown';
    totals.set(key, (totals.get(key) ?? 0) + values.battles);
  }
  return Array.from(totals, ([key, count]) => ({
    key, count, label: key ? TANK_TYPE_LABELS[key] ?? 'Other' : 'All classes',
    share: count / (totals.get('') || 1) * 100,
  }));
});
const filtered = computed(() => {
  const key = sortBy.value;
  return rows.value.filter(r => matches(r) && matchesType(r))
    .sort((a, b) => compareValues(a.values[key] ?? null, b.values[key] ?? null, ascending.value) ||
      vehicleNames.compare(a.values.name, b.values.name));
});
const peakDamage = computed(() => filtered.value.reduce((max, row) => Math.max(max, row.values.avgDamage), 1));

const page = ref(1);
const pageSize = 50;
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)));
const start = computed(() => (page.value - 1) * pageSize);
const visible = computed(() => filtered.value.slice(start.value, start.value + pageSize));
const imageKey = (row: Row) => row.key || row.tank?.imageKey || models.vehicle(undefined, row.tankId)?.key || '';
const thumbnails = useTankThumbnails(() => visible.value.map(imageKey));
const showModels = computed(() => visible.value.some(row => thumbnails.value[imageKey(row)]));
const scroller = ref<HTMLElement | null>(null);
watch(pageCount, max => { if (page.value > max) page.value = max; });
watch([mode, period, owned, search, tier, type, nation, sortBy, ascending], () => {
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
  if (router.currentRoute.value.query.owned === '1' && wg.garage) {
    mode.value = 'Career';
    resetFilters();
    owned.value = true;
    page.value = 1;
    restore = null;
    void router.replace('/tanks');
  }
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
    case 'damageDelta': case 'assistDelta': return formatMetric('avgDamage', v, true);
    case 'survivalDelta': return formatMetric('survivalRate', v, true);
    case 'earlierDamage': case 'earlierBattles': return v.toLocaleString(locale.value);
    default: return formatMetric(key, v);
  }
}

function rating(row: Row, key: Column) {
  const v = row.values[key];
  if (v == null) return;
  if (key === 'winRate') return getWrColor(Number(v));
  if (key === 'wn8') return getWn8Color(Number(v));
}
</script>

<template>
  <div class="page collection">
    <div class="page-head">
      <div class="tools">
        <h2>{{ $t('Tanks') }}</h2>
        <div class="tabs">
          <button v-for="name of modes" :key="name" :aria-pressed="mode === name" @click="mode = name">{{ $t(name) }}</button>
        </div>
      </div>
      <div class="tools">
        <TankPicker compact class="guide-picker" :model-value="null" :tanks="guideTanks" label="Equipment and crew"
          @update:model-value="tank => openGuide('setup', tank)" />
        <TankPicker compact class="field-picker" :model-value="null" :tanks="guideTanks" label="Field modifications"
          @update:model-value="tank => openGuide('fm', tank)" />
        <button class="btn" :disabled="busy" @click="refresh">{{ busy ? $t('Loading…') : $t('Refresh') }}</button>
        <RouterLink class="btn primary" to="/compare">{{ $t('Compare WG careers') }}</RouterLink>
      </div>
    </div>

    <p v-if="mode === 'Career'" class="note">{{ $t('Career results from Wargaming · Class bars show the share of battles played.') }}</p>
    <p v-else-if="mode === 'Recent'" class="note">{{ $t('Complete local random battle reports · Net credits show the total for the selected period.') }}</p>
    <div v-else-if="!busy && !localError" class="tools">
      <b role="status">{{ $t('Tanks with enough reports to compare · {0} of {1}', coverage.compared, coverage.total) }}</b>
      <details>
        <summary class="text-gold cursor-pointer">{{ $t('How do we calculate this?') }}</summary>
        <p class="note">
          {{ $t('Average damage down by at least') }} {{ MIN_DAMAGE_DROP }} {{ $t('and') }} {{ MIN_DAMAGE_DROP_PERCENT }}{{ $t('% vs. up to 30 earlier battles. At least') }} {{ MIN_PRACTICE_BATTLES }} {{ $t('full reports per sample. Δ = recent − earlier, pp = percentage points.') }}
        </p>
      </details>
    </div>

    <div v-if="candidates.length" class="classes" role="group" :aria-label="$t('Battles by tank class')">
      <button v-for="item of classes" :key="item.key" :aria-pressed="type === item.key"
        :disabled="!!item.key && !item.count && item.key !== type" @click="type = type === item.key ? '' : item.key">
        <span>
          <img v-if="tankTypeIcon(item.key)" :src="tankTypeIcon(item.key, type === item.key)" alt="" />
          {{ $t(item.label) }}
        </span>
        <small>{{ formatMetric('battles', item.count) }} {{ $noun(item.count, 'battle') }}</small>
        <TankProfile v-if="!item.key || tankTypeIcon(item.key)" class="profile" :type="item.key" />
        <i :style="{ width: item.share + '%' }" aria-hidden="true" />
      </button>
    </div>

    <div class="tools filters">
      <label v-if="wg.garage" class="tools cursor-pointer min-h-11">
        <input v-model="owned" type="checkbox" class="accent-gold w-5 h-5" />{{ $t('In garage only') }}
      </label>
      <input v-model="search" class="field" type="search" :placeholder="$t('Search tanks')" :aria-label="$t('Search tanks')" />
      <select v-if="mode !== 'Career'" v-model="period" class="field" :aria-label="$t('Report period')">
        <option v-for="days in periods" :key="days" :value="days">{{ $t(tankPeriodLabel(days)) }}</option>
      </select>
      <select v-model="tier" class="field" :aria-label="$t('Tier')">
        <option value="">{{ $t('All tiers') }}</option>
        <option v-if="tier && !tiers.includes(tier)" :value="tier">{{ $t('Tier') }} {{ romanTier(tier) }}</option>
        <option v-for="t of tiers" :key="t" :value="t">{{ $t('Tier') }} {{ romanTier(t) }}</option>
      </select>
      <select v-model="nation" class="field illustrated nation-picker" :aria-label="$t('Nation')">
        <button type="button"><NationFlag v-if="nation" :nation="nation" label /><template v-else>{{ $t('All nations') }}</template></button>
        <option value="">{{ $t('All nations') }}</option>
        <option v-if="nation && !countries.includes(nation)" :value="nation"><NationFlag :nation="nation" label /></option>
        <option v-for="code of countries" :key="code" :value="code"><NationFlag :nation="code" label /></option>
      </select>
      <button v-if="hasFilters && (filtered.length || dropsOnly)" class="action" @click="resetFilters">{{ $t('Clear filters') }}</button>
      <button v-if="mode === 'Recent' && filtered.length" class="action sort-mastery" @click="sort('bestMastery')">
        {{ $t('Best mastery') }} <Icon v-if="sortBy === 'bestMastery'" name="down" class="caret" :class="{ up: ascending }" />
      </button>
      <div v-if="filtered.length" class="tools pages">
        <span class="note" role="status">{{ start + 1 }}–{{ start + visible.length }} {{ $t('of') }} {{ filtered.length }}</span>
        <template v-if="pageCount > 1">
          <button class="btn" :aria-label="$t('Previous page')" :disabled="page === 1" @click="page--">‹</button>
          <select v-model="page" class="field" :aria-label="$t('Page')">
            <option v-for="p in pageCount" :key="p" :value="p">{{ p }} / {{ pageCount }}</option>
          </select>
          <button class="btn" :aria-label="$t('Next page')" :disabled="page === pageCount" @click="page++">›</button>
        </template>
      </div>
    </div>
    <p v-if="store.error && mode === 'Career'" role="alert" class="error-line">{{ $error(store.error) }}</p>
    <p v-if="localError" role="alert" class="error-line">{{ $t(localError) }}</p>

    <div v-if="visible.length" ref="scroller" class="table-wrap">
      <table class="data-table" :aria-label="$t(mode) + $t(' tanks')">
        <thead>
          <tr>
            <th v-for="key of columns[mode]" :key="key" scope="col" :class="{ mastery: key === 'bestMastery' }"
              :aria-sort="sortBy === key ? ascending ? 'ascending' : 'descending' : undefined">
              <button :title="key === 'wnx' ? $t(wnxDescription) : undefined" @click="sort(key)">
                {{ $t(columnLabels[key]) }}
                <svg v-if="key === sortBy" :class="{ up: ascending }" class="caret" viewBox="0 0 12 10" width="12" height="10" aria-hidden="true">
                  <path fill="currentColor" d="M1 2h10L6 8z" />
                </svg>
              </button>
            </th>
            <th scope="col"><span class="sr-only">{{ $t('Actions') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row of visible" :key="row.id">
            <td v-for="key of columns[mode]" :key="key" :class="{ mastery: key === 'bestMastery' }">
              <RouterLink v-if="key === 'name'" class="vehicle" :to="details(row)">
                <span v-if="showModels" class="model">
                  <img v-if="thumbnails[imageKey(row)]" :src="thumbnails[imageKey(row)]" alt="" @error="delete thumbnails[imageKey(row)]" />
                  <TankProfile v-else-if="row.type" :type="row.type" />
                </span>
                <img v-if="row.type && tankTypeIcon(row.type)" :src="tankTypeIcon(row.type, row.tank?.isPremium)" :alt="$t(TANK_TYPE_LABELS[row.type])" />
                <NationFlag :nation="row.nation" :image-key="row.key" />
                <TankTier :tier="row.tier" class="tier" />
                <span class="tank-name">
                  {{ row.values.name }}
                </span>
                <MasteryBadge v-if="mode === 'Recent'" class="compact-mastery" :rank="row.values.bestMastery" best />
              </RouterLink>
              <template v-else-if="key === 'bestMastery'">
                <MasteryBadge v-if="row.values.bestMastery" :rank="row.values.bestMastery" :size="30" best />
                <span v-else>—</span>
              </template>
              <template v-else-if="key === 'wnx'">
                <WnxValue :value="row.values.wnx" :fallback="row.wnxFallback" />
                <small v-if="row.wnxRated != null && row.wnxRated < row.values.battles" class="block dim">{{ row.wnxRated }}/{{ row.values.battles }}</small>
              </template>
              <span v-else-if="key === 'avgDamage'" class="damage">
                <i class="damage-meter" aria-hidden="true">
                  <i :style="{ width: row.values.avgDamage / peakDamage * 100 + '%' }" />
                </i>
                <span>{{ value(row, key) }}</span>
              </span>
              <span v-else :class="{
                rating: rating(row, key), positive: key === 'netCredits' && Number(row.values[key]) > 0,
                negative: key === 'damageDelta' || (key === 'netCredits' && Number(row.values[key]) < 0),
              }" :style="{ '--rating': rating(row, key) }">{{ value(row, key) }}</span>
            </td>
            <td class="actions">
              <RouterLink v-if="row.key" class="action" :to="tankHistory(row.key, period)"
                :aria-label="$t('Review battles in ') + row.values.name">
                {{ dropsOnly ? $t('Review') : $t('Battles') }}<Icon v-if="dropsOnly" name="next" />
              </RouterLink>
              <RouterLink v-if="row.tank" class="action" :to="{ path: '/compare', query: { a: row.tank.tankId } }"
                :aria-label="$t('Compare WG career for ') + row.values.name" :title="$t('Compare WG career for ') + row.values.name">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <path d="M12 2v20M3 7h5v10H3zM16 5h5v14h-5z" />
                </svg>
              </RouterLink>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else-if="busy" class="blank" role="status">{{ $t('Loading tanks…') }}</div>
    <div v-else-if="hasFilters && candidates.length && !coverage.total" class="blank">
      <h3>{{ $t('No matching tanks') }}</h3>
      <button v-if="!dropsOnly" class="btn" @click="resetFilters">{{ $t('Clear filters') }}</button>
    </div>
    <div v-else-if="dropsOnly && !localError" class="blank">
      <h3>{{ coverage.compared ? $t('No significant damage drop') : $t('Too few reports for a comparison') }}</h3>
      <p v-if="!coverage.compared">{{ $t('Try a different period or play more battles in the same tank.') }}</p>
      <button class="btn mt-3" @click="mode = 'Recent'">{{ $t('Recent results') }}</button>
    </div>
    <p v-else-if="mode === 'Recent' && !localError" class="blank">{{ $t('No complete local reports for this period. Try a longer period or check your replay folder in') }} <RouterLink class="text-gold" to="/settings">{{ $t('Settings') }}</RouterLink>.</p>
    <p v-else-if="mode === 'Career' && !store.error" class="blank">{{ $t('No WG career data loaded. Refresh when online, or choose Recent for local reports.') }}</p>
  </div>
</template>

<style scoped>
.collection { display: flex; flex-direction: column; height: 100%; min-height: 490px; padding-bottom: 1rem; }
.collection .page-head { margin-bottom: .5rem; }
.collection h2 { margin-right: 1rem; }
.classes {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 8px;
  margin-top: 16px;
}
.classes button {
  position: relative;
  display: grid;
  align-content: space-between;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  overflow: hidden;
  gap: 6px;
  padding: 12px 14px 13px;
  color: var(--fg);
  text-align: left;
  font-weight: 700;
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 9px;
  container-type: inline-size;
}
.classes button:hover, .classes button[aria-pressed=true] {
  color: var(--gold);
  border-color: color-mix(in srgb, var(--gold) 50%, var(--line));
  background: var(--gold-bg);
}
.classes span { display: flex; align-items: center; grid-column: 1/-1; gap: 6px; line-height: 1.3; align-self: start; }
.classes img { width: 23px; height: 23px; object-fit: contain; }
.classes small { font-size: 13px; font-weight: 400; color: var(--muted); overflow-wrap: anywhere; }
.classes i { position: absolute; bottom: 0; left: 0; height: 3px; background: var(--bar); }
.classes button[aria-pressed=true] i { background: var(--gold); }
.profile {
  width: min(48cqw, 100px);
  color: var(--bar);
  transition: color .18s, transform .18s;
}
.classes button:is(:hover, [aria-pressed=true]) .profile { color: var(--gold); }
.classes button:hover .profile { transform: translateX(-3px); }
@container (max-width: 151px) {
  .classes .profile { width: 42cqw; }
}
@container (max-width: 135px) {
  .classes .profile { display: none; }
}
.filters { margin: 1rem 0; gap: 8px; }
.filters input.field { width: clamp(150px, 18vw, 270px); }
.pages { margin-left: auto; gap: 6px; }
.pages button { width: 42px; font-size: 1.5rem; }
.pages .note { margin-right: 6px; }
.table-wrap { border: 1px solid var(--line); border-radius: var(--radius); overflow: auto; min-height: 160px; scroll-padding-top: 48px; }
.table-wrap .data-table th { padding-block: 0; }
.caret { display: inline-block; margin-left: 2px; }
.caret.up { transform: rotate(180deg); }
.vehicle { display: flex; align-items: center; gap: .5rem; min-height: 42px; font-weight: 700; }
.vehicle:hover { color: var(--gold); text-decoration: underline; text-underline-offset: .2em; }
.nation-picker { min-width: 165px; }
.vehicle img { width: 23px; height: 23px; object-fit: contain; }
.model { width: 64px; height: 40px; color: var(--bar); display: grid; place-items: center; }
.vehicle .model img { width: 100%; height: 100%; }
.tier { width: 1.65rem; text-align: center; }
.actions { width: 3rem; }
.actions a { min-width: 42px; vertical-align: middle; }
.damage { display: flex; align-items: center; justify-content: flex-end; gap: .6rem; }
.damage-meter { display: block; width: clamp(42px, 5vw, 95px); background: var(--sub); height: 5px; }
.damage-meter i { display: block; background: var(--bar); height: 100%; }
.damage-meter, .damage-meter i { border-radius: 4px; }
tr:hover .damage-meter i { background: var(--gold); }
.damage > span { min-width: 5ch; }
.sort-mastery, .compact-mastery { display: none; }
@media (max-width: 1300px) {
  .damage-meter { display: none; }
}
@media (max-width: 1190px) {
  .mastery { display: none; }
  .compact-mastery { display: inline-grid; }
  .sort-mastery { display: inline-flex; padding-inline: 5px; }
  .tank-name { max-width: 128px; white-space: normal; overflow-wrap: anywhere; }
  .data-table th button { white-space: normal; }
  .vehicle { gap: .3rem; }
  .classes button { padding: .55rem .5rem .7rem; font-size: 13px; gap: .35rem; }
  .classes img { width: 21px; height: 21px; }
  .classes small { font-size: 12px; }
}
@media (max-width: 980px), (max-height: 670px) {
  .classes img, .profile { display: none; }
  .classes { margin-top: .5rem; }
  .filters { margin: .55rem 0; }
  .filters input.field { padding-inline: .5rem; }
  .filters select.field { padding-inline-start: .5rem; }
  .collection { min-height: 460px; }
}
@media (max-width: 780px) {
  .classes { grid-auto-flow: row; grid-template-columns: repeat(3, 1fr); }
  .collection { min-height: 680px; }
}
@media (max-width: 560px) {
  .classes { grid-template-columns: repeat(2, 1fr); }
}
</style>
