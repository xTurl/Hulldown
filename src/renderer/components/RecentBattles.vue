<script setup lang="ts">
import { identifies, useNotebook } from '../stores/notebook';
import TankTier from './TankTier.vue';
import MasteryBadge from './MasteryBadge.vue';
import { mapLabel } from '../i18n';
import WnxValue from './WnxValue.vue';
import { battleCoachHint, battleStatus, battleTimes, hasBattleCoach, type BattleView } from '../utils/battleStatus';
import { useScanStore } from '../stores/scan';
import { computed, nextTick, onActivated, ref } from 'vue';
import type { BattleRecord, SessionReview, SessionSort } from '../../shared/types';
import { getWn8Color } from '../../shared/utils/wn8';
import { tankTypeIcon } from '../utils/tankDisplay';
import { ratingHint, wn8Label, clock, date, number, wnxDescription } from '../utils/format';
import Icon from './Icon.vue';
import TankThumbnail from './TankThumbnail.vue';

const book = useNotebook();
const scan = useScanStore();
const props = defineProps<{
  review: SessionReview;
  highlight: number | null;
  evidence: number[];
  sort: SessionSort;
  ascending: boolean;
  limit: number;
  library: boolean;
  earlyOnly: boolean;
  hidden: boolean;
  loading: boolean;
}>();
const emit = defineEmits<{
  open: [b: BattleRecord, view?: BattleView];
  coachHelp: [battle?: BattleRecord];
  focus: [id: number | null];
  sort: [key: SessionSort];
  page: [offset: number];
  toggle: [];
  filter: [];
}>();
const columns = [
  ['playedAt', 'Time'],
  ['tankName', 'Tank'],
  ['mapName', 'Map'],
  ['result', 'Result'],
  ['lifeTime', 'Alive / Battle'],
  ['damage', 'Damage'],
  ['assist', 'Assist'],
  ['kills', 'Frags'],
  ['wn8', 'WN8'],
  ['wnx', 'WNX'],
] as const;
const ordinals = computed(() => new Map(props.review.chart.map((b, i) => [b.id, i + 1])));
const dates = computed(
  () => date.format(props.review.startedAt ?? 0) !== date.format(props.review.endedAt ?? 0),
);
const total = computed(() => (props.earlyOnly ? (props.review.earlyDeaths ?? 0) : props.review.count));
const end = computed(() => props.review.offset + props.review.rows.length);
const chartVisible = computed(() => !props.library && !props.hidden && props.review.chart.some(b => b.result !== 'incomplete'));
const log = ref<HTMLElement>();
const scroller = ref<HTMLElement>();
// The cached dashboard keeps its rows, but detaching the nested scroller
// resets its position. Resolve the opener by ID in case a scan changed order.
let resume: { id: number; view?: BattleView; top: number } | undefined;
function open(battle: BattleRecord, view?: BattleView) {
  resume = { id: battle.id, view, top: scroller.value?.scrollTop ?? 0 };
  emit('open', battle, view);
}
onActivated(async () => {
  if (!resume) return;
  await nextTick();
  const el = scroller.value;
  const { id, view, top } = resume;
  resume = undefined;
  if (!el?.isConnected) return;
  el.scrollTop = top;
  const row = el.querySelector<HTMLElement>(`[data-battle-id="${id}"]`);
  const target = row?.querySelector<HTMLButtonElement>(`button.${view ?? 'tank'}`) ?? row?.querySelector('button');
  target?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
function battleLabel(b: BattleRecord) {
  return [b.tankName, mapLabel(b.mapName), date.format(b.playedAt), clock.format(b.playedAt)].join(' · ');
}
function resetScroll() {
  if (scroller.value) scroller.value.scrollTop = 0;
}
function jump() {
  resetScroll();
  log.value?.focus({ preventScroll: true });
  log.value?.scrollIntoView({ block: 'start' });
}
defineExpose({ jump, resetScroll, scrolled: () => !!(resume?.top || scroller.value?.scrollTop), focusLog: () => log.value?.focus() });
</script>
<template>
  <section ref="log" tabindex="-1" :aria-label="$t('Battle log')">
    <div class="tools controls">
      <h3 class="section-title">{{ $t('Battle log') }}{{ library ? ' · ' + number(total) : '' }}</h3>
      <button v-if="library" class="action coach-rule" aria-haspopup="dialog" @click="$emit('coachHelp')">
        <Icon name="info" /> {{ $t('When does the coach work?') }}
      </button>
      <button
        v-if="!library && review.count > 1 && (review.earlyDeaths || earlyOnly)"
        class="action"
        :disabled="loading"
        :aria-pressed="earlyOnly"
        :class="{ chosen: earlyOnly }"
        :title="$t('Log only · Full reports with the tank destroyed before 2:00')"
        @click="$emit('filter')"
      >
        {{ earlyOnly ? '✓ ' : '' }}{{ $t('Under 2:00 (') }}{{ review.earlyDeaths ?? 0 }}{{ earlyOnly ? $t(' of ') + number(review.count) : '' }})
      </button>
      <button
        v-if="!library && review.count > 1 && review.chart.some((b) => b.result !== 'incomplete')"
        class="action ml-auto"
        :aria-expanded="!hidden"
        @click="$emit('toggle')"
      >
        <Icon name="session" />{{ hidden ? $t('Show') : $t('Hide') }} {{ $t('chart') }}
      </button>
      <router-link v-if="!library" class="action" to="/?period=library">{{ $t('All battles') }} <Icon name="next" class="size-4" /></router-link>
      <router-link v-else class="action" to="/?period=last">{{ $t('Last session') }} <Icon name="next" class="size-4" /></router-link>
    </div>
    <p class="note mb-2" v-if="earlyOnly">
      {{ $t('Only the log is filtered. Full reports with the tank destroyed before 2:00.') }}
    </p>
    <div ref="scroller" class="scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th
              v-for="([key, label], i) of columns"
              :key="key"
              scope="col"
              :data-field="key"
              :aria-sort="sort === key ? (ascending ? 'ascending' : 'descending') : 'none'"
              :class="{ left: i < 4 }"
              :title="key === 'wnx' ? $t(wnxDescription) : key === 'lifeTime' ? $t('Time alive / total battle time (mm:ss). Sort by time alive.') : ''"
            >
              <button @click="$emit('sort', key)">
                <span class="sort-label">{{ $t(label) }}<Icon v-if="sort === key" name="down" class="sort-arrow" :class="{ up: ascending }" /></span>
              </button>
            </th>
            <th scope="col" class="reports">{{ $t('Reports') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="b in review.rows"
            :key="b.id"
            :class="{ related: highlight === b.id, proof: evidence.includes(b.id) }"
            :data-battle-id="b.id"
            @click="open(b)"
            @mousemove="($event.movementX || $event.movementY) && $emit('focus', b.id)"
          >
            <td class="dim" data-field="playedAt" :title="date.format(b.playedAt)">
              <span v-if="book.entries.some(e => e.favorite && identifies(b, e))" class="text-gold" :title="$t('Favourite battle')">★</span>
              <small v-if="dates">{{ date.format(b.playedAt) }}</small>
              <span v-if="chartVisible && ordinals.has(b.id)" class="ordinal">{{ ordinals.get(b.id) }}</span
              >{{ clock.format(b.playedAt) }}
            </td>
            <td data-field="tankName" class="left">
              <button
                class="tank flex items-center gap-1"
                @focus="$emit('focus', b.id)"
                :aria-label="$t('Open ') + battleLabel(b)"
                :title="battleLabel(b)"
              >
                <TankThumbnail v-if="(b.vehicleCount ?? 1) === 1" :image-key="b.tankKey" :type="b.tankType" />
                <img
                  v-if="tankTypeIcon(b.tankType)"
                  :src="tankTypeIcon(b.tankType, b.tankIsPremium)"
                  class="w-5 h-5 object-contain"
                  alt=""
                />
                <TankTier v-if="(b.vehicleCount ?? 1) === 1" :image-key="b.tankKey" :tank-id="b.tankId" :tier="b.tankTier" />
                <b :title="b.tankName">{{ b.tankName }}</b>
                <MasteryBadge :rank="b.markOfMastery" :size="21" />
              </button>
            </td>
            <td data-field="mapName" class="left dim">
              <span class="block truncate" :title="mapLabel(b.mapName)">{{
                mapLabel(b.mapName)
              }}</span>
              <small v-if="library">{{
                b.bonusType === 1 ? $t('Random') : b.bonusType == null ? $t('Unknown mode') : $t('Other mode')
              }}</small>
            </td>
            <td data-field="result" class="left">
              <b class="outcome" :class="b.result" :title="b.counterGroup ? $t('Open for combined results') : undefined">{{
                $t(battleStatus(b, scan.lastScan || Date.now()))
              }}</b
              ><small v-if="b.statsEstimated">{{ $t('Counters') }}</small
              ><small v-else-if="b.source === 'report'">{{ $t('Garage') }}</small>
            </td>
            <td data-field="lifeTime" :title="b.localDetails ? $t('~ estimated time · ≤ latest possible finish · — unavailable') : undefined">{{ battleTimes(b) }}</td>
            <td v-for="key in ['damage', 'assist', 'kills'] as const" :key="key" :data-field="key">
              {{ b.result === 'incomplete' ? '—' : number(b[key]) }}
            </td>
            <td data-field="wn8" :title="ratingHint('WN8', b.wn8 != null && b.statsEstimated)"
              :class="{ rating: b.wn8 != null }" :style="{ '--rating': getWn8Color(b.wn8 ?? 0) }">
              {{ wn8Label(b.wn8) }}
            </td>
            <td data-field="wnx">
              <WnxValue :value="b.wnx" :fallback="b.wnxFallback" :estimated="b.statsEstimated" />
            </td>
            <td class="reports" @click.stop>
              <div class="report-actions" @focusin="$emit('focus', b.id)">
                <button
                  class="stats"
                  :aria-label="$t(b.result === 'incomplete' ? 'Details for {0}' : 'Statistics for {0}', battleLabel(b))"
                  @click="open(b, 'stats')"
                >
                  <Icon name="session" />{{ b.result === 'incomplete' ? $t('Details') : $t('Statistics') }}
                </button>
                <button
                  v-if="hasBattleCoach(b)"
                  class="coach"
                  :aria-label="$t('Coach report for {0}', battleLabel(b))"
                  :title="$t('Coach report')"
                  @click="open(b, 'coach')"
                >
                  <Icon name="coach" />{{ $t('Coach') }}
                </button>
                <button
                  v-else
                  class="coach-help"
                  aria-haspopup="dialog"
                  :aria-label="$t('Why is Coach unavailable for {0}?', battleLabel(b))"
                  :aria-description="$t(battleCoachHint(b, scan.lastScan || Date.now()))"
                  @click="$emit('coachHelp', b)"
                >
                  <Icon name="info" />{{ $t('Coach') }}
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="total > limit" class="spread my-3">
      <button
        class="btn"
        :disabled="loading || !review.offset"
        @click="$emit('page', Math.max(0, review.offset - limit))"
      >
        <Icon name="next" class="size-4 rotate-180" /> {{ $t('Previous') }}
      </button>
      <span class="note" role="status">{{ number(review.offset + 1) }}–{{ number(end) }} {{ $t('of') }} {{ number(total) }}</span>
      <button class="btn" :disabled="loading || end >= total" @click="$emit('page', end)">{{ $t('Next') }} <Icon name="next" class="size-4" /></button>
    </div>
  </section>
</template>
<style scoped>
.controls {
  gap: 8px;
  min-height: 56px;
}
.outcome {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  text-transform: capitalize;
  font-size: 13px;
}
.outcome::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background-color: currentColor;
  transform: rotate(45deg);
}
.controls [aria-pressed='true'] {
  background: var(--gold-bg);
}
.data-table tr.related td:first-child {
  box-shadow: inset 3px 0 var(--gold);
}
.scroll {
  container-type: inline-size;
  overflow-x: auto;
  scroll-padding-top: 52px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  max-height: calc(100vh - 135px);
}
.data-table {
  display: block;
  --time: 84px;
  --outcome: 104px 124px;
  --combat: 101px 70px 91px;
  --ratings: 65px 80px;
  --reports: 202px;
  --pad: 9px;
}
thead, tbody { display: block; }
thead { position: sticky; top: 0; z-index: 2; }
tr {
  --vehicle: minmax(0, 1fr);
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: 1fr 1fr;
  grid-template-columns: var(--time) var(--vehicle) var(--outcome) var(--combat) var(--ratings) var(--reports);
  min-width: 620px;
  border-bottom: 1px solid var(--line);
}
thead tr {
  --vehicle: 62px minmax(0, 1fr);
  min-height: 44px;
  background: var(--table-head);
}
tbody tr:last-child { border-bottom: 0; }
.data-table tr.related {
  background: color-mix(in srgb, var(--accent) 8%, var(--card));
}
tbody tr { grid-template-rows: minmax(28px, auto) minmax(27px, auto); cursor: pointer; }
@media (max-height: 1000px) {
  tbody tr { grid-template-rows: repeat(2, minmax(24px, auto)); }
}
.data-table :is(td, th) {
  grid-row: span 2;
  min-width: 0;
  height: auto;
  padding-inline: var(--pad);
  align-content: center;
  border-bottom: 0;
}
.data-table th { position: static; background: none; }
.data-table th button { position: relative; min-height: 0; height: 100%; }
.sort-label { position: relative; }
.sort-arrow { position: absolute; left: calc(100% + 3px); top: 50%; translate: 0 -50%; width: 12px; height: 12px }
.sort-arrow.up { transform: rotate(180deg) }
th:not(.left) .sort-arrow { left: auto; right: calc(100% + 3px); }
.data-table td:first-child, .data-table th:first-child { padding-left: 12px; }
.ordinal { display: inline-block; font-size: 11px; width: 1.8em; color: var(--faint); }
.related .ordinal { color: var(--gold); font-weight: bold; }
.proof .ordinal { color: var(--gold); font-weight: bold; }
.proof td:first-child { box-shadow: inset 2px 0 var(--control); }

/* Stack the map under the tank but keep both headings independently sortable. */
.data-table td[data-field="tankName"] { grid-row: span 1; align-content: end; }
.data-table td[data-field="mapName"] {
  grid-row: span 1;
  align-content: start;
  display: flex;
  align-items: flex-start;
  font-size: 12px;
  gap: 6px;
}
th[data-field="mapName"] button::before {
  content: '/';
  position: absolute;
  left: -16px;
  color: var(--faint);
}
.tank { position: relative; max-width: 100%; text-align: left; }
.tank b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.3; }
.tank img { flex: none; }
@container (792px < width < 1260px) {
  td:has(.thumbnail) .tank { padding-left: 60px; }
  .thumbnail { position: absolute; left: 0; top: 100%; transform: translateY(-50%); }
  td:has(.thumbnail) + td[data-field="mapName"] { --model-space: 60px; }
  td:has(.tank img) + td[data-field="mapName"] { --class-space: 24px; }
  .data-table td[data-field="mapName"] { padding-left: calc(var(--pad) + var(--model-space, 0px) + var(--class-space, 0px)); }
}
small { display: block; font-size: 11px; color: var(--muted); }
td[data-field="damage"] { font-weight: 700; }
.data-table .reports {
  padding-inline: 8px;
  text-align: center;
  margin-left: 6px;
  border-left: 1px solid var(--line);
  cursor: default;
}
.report-actions {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
  gap: 6px;
}
.report-actions button {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  font-size: 12px;
  font-weight: 700;
  border: 1px solid transparent;
  color: var(--muted);
  border-radius: 6px;
}
.report-actions svg { width: 16px; height: 16px; }
.report-actions .coach:enabled { color: var(--gold); }
.report-actions button:enabled:hover { color: var(--gold); background-color: var(--gold-bg); }
.report-actions .coach-help { color: var(--muted); background: none; }
@container (min-width: 1380px) {
  .data-table { --time: 96px; --outcome: 120px 135px; --combat: 112px 86px 104px; --ratings: 80px 94px; --reports: 222px; }
}
@container (min-width: 1260px) {
  .data-table tr { --vehicle: minmax(0, 1.5fr) minmax(0, 1fr); }
  .data-table td:is([data-field="tankName"], [data-field="mapName"]) {
    grid-row: span 2;
    display: block;
    padding-left: var(--pad);
    align-content: center;
    font-size: inherit;
  }
  th[data-field="mapName"] button::before { content: none; }
}
@container (max-width: 1140px) {
  .outcome::before { display: none; }
  .data-table { --time: 79px; --outcome: 104px 118px; --combat: 96px 65px 87px; --ratings: 61px 76px; --reports: 158px; --pad: 7px; }
  .report-actions button:not(.coach-help) svg { display: none; }
  .report-actions .coach-help { gap: 2px; }
}
@container (max-width: 1024px) {
  .data-table { --outcome: 134px; }
  .data-table [data-field="result"], .data-table [data-field="lifeTime"] {
    grid-row: span 1;
    text-align: left;
  }
  .data-table td[data-field="result"] { align-content: end; }
  .data-table td[data-field="lifeTime"] { align-content: start; font-size: 12px; color: var(--muted); }
  th[data-field="lifeTime"] .sort-label .sort-arrow { right: auto; left: calc(100% + 3px); }
  td[data-field="result"] small { display: inline; margin-left: 6px; }
  thead tr { min-height: 52px; }
}
@container (max-width: 924px) {
  .data-table { --ratings: 74px; --time: 73px; --pad: 6px; }
  .data-table :is([data-field="wn8"], [data-field="wnx"]) { grid-row: span 1; }
  .data-table td[data-field="wn8"] { align-content: end; }
  .data-table td[data-field="wnx"] { align-content: start; }
}
@container (max-width: 856px) {
  .data-table { --combat: 96px 86px; }
  .data-table :is([data-field="damage"], [data-field="assist"]) { grid-row: span 1; }
  .data-table td[data-field="damage"] { align-content: end; }
  .data-table td[data-field="assist"] { align-content: start; color: var(--muted); }
}
@container (max-width: 792px) {
  .data-table { --reports: 96px; --outcome: 121px; --time: 65px; --ratings: 62px; --combat: 86px 74px; --pad: 5px; }
  .data-table th { font-size: 11px; }
  .ordinal { width: 1.5em; }
  .data-table :is(td, th):first-child { padding-left: 8px; }
  .data-table .reports { margin-left: 4px; padding-inline: 6px; }
  .report-actions { grid-template-columns: 1fr; gap: 2px; padding-block: 4px; }
  .report-actions button { min-height: 26px; }
  .tank img, .thumbnail { display: none; }
}
</style>
