<script setup lang="ts">
import NationFlag from '../components/NationFlag.vue';
import TankSelect from '../components/TankSelect.vue';
import MasteryBadge from '../components/MasteryBadge.vue';
import { romanTier } from '../../shared/utils/vehicles';
import { mapLabel, language, tr } from '../i18n';
import { uiEvent } from '../diagnostics';
import Icon from '../components/Icon.vue';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { TankAdvice, ReplayTankStat, TankDetails } from '../../shared/types';
import { friendlyWgError } from '../../shared/utils/wgErrors';
import { getWrColor } from '../../shared/utils/wn8';
import { DAY } from '../../shared/utils/time';
import TankMetrics from '../components/TankMetrics.vue';
import TankSetupGuide from '../components/TankSetupGuide.vue';
import FieldModifications from '../components/FieldModifications.vue';
import { fieldVehicleById } from '../data/field-vehicles';
import CoachShooting from '../components/CoachShooting.vue';
import CoachLesson from '../components/CoachLesson.vue';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { useTankPresentation } from '../stores/tankPresentation';
import { useTankThumbnails } from '../composables/useTankThumbnails';
import { useTanksStore } from '../stores/tanks';
import { TANK_TYPE_LABELS, tankTypeIcon } from '../utils/tankDisplay';
import { formatMetric, tankHistory, tankPeriod, tankPeriodLabel, tankPeriods } from '../utils/tankMetrics';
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
const catalogueTank = computed(() => fieldVehicleById.get(Number(props.id)));
const models = useTankPresentation();
const imageKey = computed(() => recent.value?.tankKey || tank.value?.imageKey || models.vehicle(undefined, Number(props.id))?.key || '');
const thumbnails = useTankThumbnails(() => [imageKey.value]);
const identity = computed(() => tank.value && tank.value.type !== 'unknown' ? tank.value : catalogueTank.value ?? tank.value);
const title = computed(() => tank.value?.name ?? recent.value?.tankName ?? catalogueTank.value?.name ?? tr('Tank details'));
const loading = ref(false);
const localLoading = ref(false);
const hasOlder = ref(false);
const mapLoading = ref(false);
const error = ref('');
const replayError = ref('');
const tipsError = ref('');
const mapsError = ref('');
const maps = ref<Awaited<ReturnType<Window['api']['getTankMapStats']>>>([]);
const tips = ref<TankAdvice | null>(null);
const tab = computed<'stats' | 'maps' | 'setup' | 'fm'>({
  get: () => route.query.tab === 'setup' || route.query.tab === 'fm' || route.query.tab === 'maps' ? route.query.tab : 'stats',
  set: value => { void router.replace({ query: { ...route.query, tab: value === 'stats' ? undefined : value } }); },
});
const showReports = computed(() => tab.value === 'stats' || tab.value === 'maps');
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
  hasOlder.value = false;
  replayError.value = tipsError.value = '';
  const [results, advice] = await Promise.allSettled([
    window.api.getTankRecentStats(period.value * DAY),
    window.api.getLocalTankTips(id, language.value),
  ]);
  if (token !== localRequest) return;
  if (advice.status === 'fulfilled') tips.value = advice.value;
  else tipsError.value = 'Could not load local practice tips.';
  if (results.status === 'fulfilled') {
    reports.value = results.value;
    if (!recent.value && period.value) {
      try {
        const all = await window.api.getTankRecentStats(0);
        if (token !== localRequest) return;
        hasOlder.value = all.some(t => t.tankId === id && (!selectedKey.value || t.tankKey === selectedKey.value));
      } catch {
        // The extra link is optional. Keep the selected sample and the WG career.
        uiEvent('tank-view', 'warn');
      }
    }
    uiEvent('tank-view', recent.value ? 'ok' : 'empty', {
      count: recent.value?.battles ?? 0, match: recent.value?.tankId === id, full: true,
    });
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
  if (tab.value !== 'fm' && list.some(t => t.tankId === Number(props.id))) void loadDetails();
});
useBattlesInvalidation(loadReplays);
onBeforeUnmount(() => {
  request++;
  localRequest++;
});
// The catalogue works without a WG career. Played tanks can also have
// updated compatibility and crew details in the public sync.
const offlineGuide = computed(() => tab.value === 'fm' ||
  (tab.value === 'setup' && catalogueTank.value && !store.tankList.some(t => t.tankId === Number(props.id))));
watch([() => props.id, offlineGuide], ([id, offline], [previous]) => {
  if (id !== previous) {
    request++;
    loading.value = false;
    error.value = '';
    details.value = null;
  }
  if (!offline && !loading.value && !details.value && !error.value) void loadDetails();
}, { immediate: true });
watch([() => props.id, period, language], ([id], [previous]) => {
  reports.value = [];
  maps.value = [];
  if (id !== previous) tips.value = null;
  void loadReplays();
}, { immediate: true });
</script>

<template>
  <div class="page detail">
    <div class="page-head">
      <div class="tools">
        <img v-if="thumbnails[imageKey]" :src="thumbnails[imageKey]" alt="" width="120" height="75" @error="delete thumbnails[imageKey]" />
        <div>
          <h2>{{ title }}</h2>
          <p v-if="identity" class="identity">
            <img v-if="tankTypeIcon(identity.type)" :src="tankTypeIcon(identity.type, tank?.isPremium)" alt="" />
            {{ $t('Tier') }} {{ romanTier(identity.tier) }} · {{ $t(TANK_TYPE_LABELS[identity.type] ?? identity.type) }}
            <NationFlag :nation="identity.nation" />
            <span v-if="tank?.isPremium" class="text-gold">Premium</span>
          </p>
        </div>
      </div>
      <div class="tools">
        <RouterLink class="action" to="/tanks">{{ $t('All tanks') }}</RouterLink>
        <button class="btn" :disabled="store.loading || loading || localLoading" @click="refresh">
          {{ store.loading || loading || localLoading ? $t('Loading…') : $t('Refresh') }}
        </button>
        <RouterLink v-if="tank" class="btn primary" :to="{ path: '/compare', query: { a: id } }">{{ $t('Compare WG careers') }}</RouterLink>
      </div>
    </div>

    <p v-if="showReports && (error || store.error || details?.stale)" role="alert" class="error-line">
      {{ $error(error || store.error) || $t('Wargaming is unavailable.') }} {{ tank ? $t('Showing the last available career results.') : '' }}
    </p>
    <p v-if="showReports && replayError" role="alert" class="error-line">{{ $t(replayError) }}</p>

    <div :class="{ layout: showReports }">
      <section>
        <div class="spread">
          <div class="tabs">
            <button :aria-pressed="tab === 'stats'" @click="tab = 'stats'">{{ $t('Performance') }}</button>
            <button :aria-pressed="tab === 'maps'" @click="tab = 'maps'">{{ $t('Maps') }}</button>
            <button :aria-pressed="tab === 'setup'" @click="tab = 'setup'">{{ $t('Equipment and crew') }}</button>
            <button :aria-pressed="tab === 'fm'" @click="tab = 'fm'">{{ $t('Field modifications') }}</button>
          </div>
          <select v-if="showReports" v-model="period" class="field" :aria-label="$t('Local report period')">
            <option v-for="days in tankPeriods" :key="days" :value="days">{{ $t(tankPeriodLabel(days)) }}</option>
          </select>
          <RouterLink v-if="showReports && recent" class="action" :to="history">{{ $t('Review') }} {{ recent.battles }} {{ $noun(recent.battles, 'battle') }} <Icon name="next" class="size-4" /></RouterLink>
        </div>
        <label v-if="showReports && (variants.length > 1 || (selectedKey && !recent && variants.length))" class="tools my-2">
          {{ $t('Replay variant') }}
          <TankSelect :model-value="selectedKey" empty-value="" :all-label="$t('Most played in period')"
            :fallback="selectedKey + ' · ' + (localLoading ? '…' : '0')"
            :tanks="variants.map(v => ({ key: v.tankKey, tankId: v.tankId, name: v.tankKey, note: v.battles }))"
            @update:model-value="selectedKey = String($event ?? '')" />
        </label>
        <div v-if="showReports && !recent && !localLoading && !replayError" class="tools my-3">
          <p class="note">{{ selectedKey && variants.length ? $t('No full local reports for this variant in the selected period.') : $t('No full local reports for this tank in the selected period.') }}</p>
          <button v-if="hasOlder" class="action" @click="period = 0">{{ $t('Show all time') }} <Icon name="next" /></button>
        </div>
        <KeepAlive :key="id">
          <FieldModifications v-if="tab === 'fm'" :tank-id="Number(id)" :tier="tank?.tier" />
        </KeepAlive>
        <TankSetupGuide v-if="tab === 'setup'" :tank-id="Number(id)" :type="tank?.type" :tier="tank?.tier"
          :setup="details?.setup" :loading="loading" :stale="details?.stale" />
        <template v-else-if="tab === 'stats'">
          <p v-if="recent || details?.updatedAt" class="note my-3">
            <template v-if="recent">{{ $t(periodLabel) }} {{ $t('· Full local Random Battle reports. Career results from Wargaming') }}</template>
            <template v-else>{{ $t('WG career') }}</template>
            <template v-if="details?.updatedAt"> · {{ timestamp(details.updatedAt) }}</template>
          </p>
          <TankMetrics v-if="tank || recent" :left="recent" :right="tank ?? null" :left-label="$t('Local · ') + $t(periodLabel)" :right-label="$t('WG career')" />
          <p v-else-if="loading || localLoading" class="blank" role="status">{{ $t('Loading results…') }}</p>
          <p v-if="recent" class="note my-3">
            {{ $t(periodLabel) }} {{ $t('· Net credits') }} <b>{{ formatMetric('netCredits', recent.netCredits) }}</b>
            {{ $t('· Best mastery') }} <MasteryBadge v-if="recent.bestMastery" :rank="recent.bestMastery" :size="30" /><b v-else>{{ $t('None') }}</b>
          </p>
        </template>

        <template v-else-if="tab === 'maps'">
          <p class="note my-3">{{ $t(periodLabel) }} {{ $t('· 10 most played maps with at least 2 full local Random Battle reports each.') }}
            <span v-if="maps.some(m => m.battles < 10)" class="block">
              {{ $t('With fewer than 10 battles, changing one loss to a win shifts the win rate by over 10 percentage points.') }}
            </span>
          </p>
          <p v-if="mapsError" class="error-line" role="alert">{{ $t(mapsError) }}</p>
          <table v-if="maps.length" class="data-table">
            <thead>
              <tr><th>{{ $t('Map') }}</th><th>{{ $t('Battles') }}</th><th>{{ $t('Win rate') }}</th><th>{{ $t('Avg damage') }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="map in maps" :key="map.mapName">
                <td><RouterLink v-if="recent" class="hover:text-gold" :to="{path:'/',query:{...history.query,map:map.mapName}}">{{ mapLabel(map.mapName) }} <Icon name="next" class="size-4" /></RouterLink><span v-else>{{ mapLabel(map.mapName) }}</span></td>
                <td>{{ map.battles }}</td>
                <td><span class="rating" :style="{ '--rating': getWrColor(map.winRate) }">{{ formatMetric('winRate', map.winRate) }}</span></td>
                <td>{{ formatMetric('avgDamage', map.avgDamage) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-else-if="!mapsError && !replayError && (recent || localLoading)" class="blank" role="status">{{ localLoading || mapLoading ? $t('Loading maps…') : $t('No map has two reports yet.') }}</p>
        </template>
      </section>

      <aside v-if="showReports" class="practice">
        <h3 class="eyebrow">{{ $t('Practice') }}</h3>
        <p class="my-2">{{ $t('Up to 20 latest local reports · all dates') }}
          <b v-if="period" class="block text-gold">{{ $t('The period filter does not apply to practice.') }}</b>
        </p>
        <p v-if="tipsError" role="alert" class="error-line">{{ $t(tipsError) }}</p>
        <template v-if="tips">
          <p class="summary">{{ $t(tips.summary) }}</p>
          <CoachLesson v-if="tips.lesson" :lesson="tips.lesson" />
          <CoachShooting :rates="tips.shooting" />
          <template v-if="tips.weaknesses.length">
            <h4>{{ $t('What to watch') }}</h4>
            <p v-for="item of tips.weaknesses" :key="item">{{ $t(item) }}</p>
          </template>
          <template v-if="!tips.lesson">
            <p v-for="tip in tips.tips" :key="tip" class="takeaway">{{ $t(tip) }}</p>
          </template>
          <template v-if="tips.strengths.length">
            <h4>{{ $t('Highlights') }}</h4>
            <p v-for="item of tips.strengths" :key="item">{{ $t(item) }}</p>
          </template>
        </template>
        <p v-else-if="!tipsError" role="status">
          {{ localLoading ? $t('Checking local reports…') : $t('Finish a random battle in this tank and save its replay for a practice drill.') }}
        </p>
        <p v-if="archiveError" role="alert" class="error-line">{{ $t(archiveError) }}</p>
        <details v-if="archive">
          <summary>{{ $t('Saved advice ·') }} {{ timestamp(archive.generatedAt) }}</summary>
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
.takeaway { padding-left: .75rem; border-left: 2px solid var(--gold); font-weight: bold; }
.practice p + p { margin-top: .45rem; }
.practice details { margin-top: 1.2rem; border-top: 1px solid var(--line); padding-top: 1rem; }
.practice summary { color: var(--gold); font-weight: bold; cursor: pointer; margin-bottom: .75rem; }
@media (max-width: 950px) {
  .layout { grid-template-columns: 1fr; gap: 1.2rem; }
}
</style>
