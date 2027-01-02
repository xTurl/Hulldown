<script setup lang='ts'>
import AdviceBasis from '../components/AdviceBasis.vue';
import { mapLabel, language, tr } from '../i18n';
import { uiEvent } from '../diagnostics';
import { dateFormatter, date, number } from '../utils/format';
import { COACH_PERIODS, coachLabels, coachPeriod } from '../../shared/utils/periods';
import { isReport, OPENING_SECONDS } from '../../shared/utils/training';
import { computed, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue';
import type { BattleRecord, SessionReview, WeeklyCoachReport } from '../../shared/types';
import { useRoute, useRouter } from 'vue-router';
import { useGoal } from '../composables/useGoal';
import { useScanStore } from '../stores/scan';
import { drillFromInsight, starterDrill, criterion, type Goal } from '../utils/drill';
import { useBattleStore } from '../stores/battle';
import CoachTimeline from '../components/CoachTimeline.vue';
import TankLabel from '../components/TankLabel.vue';
import TankSelect from '../components/TankSelect.vue';
import EvidenceList from '../components/EvidenceList.vue';
import Wn8Lab from '../components/Wn8Lab.vue';
import DrillHistory from '../components/DrillHistory.vue';
import Icon from '../components/Icon.vue';
import DrillDialog from '../components/DrillDialog.vue';

const scan = useScanStore();
const { run } = useGoal();
const route = useRoute(),
  router = useRouter();
const tab = ref<'review' | 'history' | 'lab'>('review');
function go(to: 'review' | 'history' | 'lab') {
  if (tab.value === to) return;
  void router.push({ path: '/coach', query: to === 'review' ? {} : { tab: to } });
}
const period = ref<typeof COACH_PERIODS[number]>(7);
const choice = ref('');
const options = computed(() => review.value?.insights ?? []);
const findings = computed(() => options.value.map((item, index) => ({
  key: item.key, value: item.family + '/' + item.kind + '/' + item.key,
  name: [!index && item.canTrain ? tr('Top pick') : tr(item.family), item.name, tr(item.title)].join(' · '),
  tier: review.value?.tanks.find(t => t.key === item.key)?.tier,
})));
const selection = computed(
  () => options.value.find((i) => i.family + '/' + i.kind + '/' + i.key === choice.value) ?? options.value[0],
);
const report = shallowRef<WeeklyCoachReport | null>(null);
const review = shallowRef<SessionReview | null>(null);
const { openBattle } = useBattleStore();
const highlight = ref<number | null>(null);
const pendingGoal = shallowRef<Goal | null>(null);
const week = ref('');
watch(() => route.fullPath, () => {
  // Keep the current tab and its pagination when a battle or Monitor covers Coach.
  if (route.path !== '/coach') return;
  tab.value = route.query.tab === 'lab' || route.query.tab === 'history' ? route.query.tab : 'review';
  if (route.query.weekly === '1') {
    lastWeek();
    void router.replace({ path: '/coach', query: { ...route.query, weekly: undefined } });
  }
}, { immediate: true });
function lastWeek() {
  period.value = 7;
  week.value = '';
}
function selectPeriod(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  const range = coachPeriod(value);
  if (range !== undefined) {
    period.value = range;
    week.value = '';
  } else week.value = value;
}
const history = ref<{ isoWeek: string; createdAt: number }[]>([]);
const historyFailed = ref(false);
const older = ref(false);
const readingHistory = ref(false);
const pageSize = 50;
const relatedGuide = computed(() => {
  switch (goal.value?.kind) {
    case 'opening': return ['map-awareness', 'Map awareness'];
    case 'damage': return ['damage-trading', 'Trading damage'];
    case 'accuracy': return ['hull-down', 'Hull-down positions'];
    case 'penetration': return ['ammo-types', 'Ammunition'];
    case 'assist': return ['spotting', 'Spotting'];
    default: return null;
  }
});
const error = ref('');
const loading = ref(true);
const active = ref(true);
const retry = ref(0);
const shortDate = dateFormatter({ day: 'numeric', month: 'short' });
const drill = computed(() => selection.value && drillFromInsight(selection.value));
const goal = computed(() => drill.value?.goal);
const timeline = shallowRef<BattleRecord[]>([]);
const timelineFailed = ref(false);
const tankSample = computed(() => {
  const key = goal.value?.key;
  const tank = review.value?.tanks.find(t => t.key === key);
  const recent = review.value?.comparisons.find(c => c.key === key)?.recent;
  return tank?.starts && recent ? { starts: tank.starts, type: tank.type, recent } : null;
});
watch([selection, active, tab], async ([finding, show, view], _, cleanup) => {
  highlight.value = null;
  timelineFailed.value = false;
  timeline.value = [];
  const ids = finding?.timeline?.ids;
  if (!show || view !== 'review' || !ids?.length) return;
  let stale = false;
  cleanup(() => { stale = true; });
  const rows = new Map(review.value?.chart.map(b => [b.id, b]));
  const missing = ids.filter(id => !rows.has(id));
  try {
    if (missing.length) {
      const extra = await window.api.getEvidence(missing);
      if (stale) return;
      for (const row of extra) rows.set(row.id, row);
    }
    const points = ids.flatMap(id => rows.get(id) ?? []);
    const match = points.length === ids.length && points.every(b => b.tankKey === finding.key &&
      b.battleType === finding.evidence[0]?.battleType && b.bonusType === 1 && isReport(b));
    uiEvent('coach-view', match ? 'ok' : 'warn', { count: points.length, total: ids.length, match });
    if (match) timeline.value = points;
    else timelineFailed.value = true;
  } catch {
    if (!stale) {
      timelineFailed.value = true;
      uiEvent('coach-view', 'error');
    }
  }
});
const custom = computed<Goal | null>(() => {
  const g = goal.value;
  if (!g) return null;
  if (g.kind === 'opening' || selection.value?.canTrain === false) {
    if (!tankSample.value) return null;
    const { starts, recent, type } = tankSample.value;
    return starterDrill(g, starts, recent, type);
  }
  return {
    key: g.key,
    name: g.name,
    title: 'Protect the opening',
    kind: 'opening',
    target: OPENING_SECONDS,
    instruction: 'Before the first shot, find a route back into cover. Keep contributing damage or assist.',
  };
});
const top = computed(() => report.value?.highlightBattle);
async function openTop() {
  const selected = top.value;
  if (!selected) return;
  try {
    const [row] = await window.api.getEvidence(selected.arenaId);
    if (selected !== top.value || !active.value || tab.value !== 'review') return;
    if (row?.arenaId !== selected.arenaId) {
      uiEvent('coach-view', row ? 'warn' : 'empty', { match: false });
      throw new Error();
    }
    openBattle(row);
  } catch {
    if (selected === top.value && active.value && tab.value === 'review') error.value = 'This battle is unavailable.';
  }
}
const tanks = computed(() => (report.value ? [...report.value.focusTanks, ...report.value.restTanks] : []));
const maps = computed(() =>
  report.value
    ? [...report.value.mapPlaybook, ...report.value.mapsToAvoid.map((m) => ({ ...m, tip: m.reason }))]
    : [],
);

onActivated(() => {
  active.value = true;
});
onDeactivated(() => {
  active.value = false;
  pendingGoal.value = null;
  highlight.value = null;
});

// Read one extra row so exactly 50 entries do not offer an empty page.
// Historical reports are immutable and this view is keyed by account.
async function readArchive() {
  if (readingHistory.value) return;
  readingHistory.value = true;
  try {
    const page = await window.api.getReportHistory(pageSize + 1, history.value.length);
    history.value.push(...page.slice(0, pageSize));
    older.value = page.length > pageSize;
    historyFailed.value = false;
  } catch {
    historyFailed.value = true;
  } finally {
    readingHistory.value = false;
  }
}
void readArchive();

// Selecting a saved report is read-only. A new scan refreshes the rolling
// report in place and never changes the historical report under the reader.
watch(
  [active, week, period, tab, () => (week.value ? null : scan.battlesVersion), retry, language],
  async ([show, selected, range, view], previous, cleanup) => {
    if (!show || view !== 'review') return;
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    if (previous?.[1] !== selected || previous?.[2] !== range) {
      choice.value = '';
      report.value = null;
      review.value = null;
      highlight.value = null;
    }
    loading.value = true;
    error.value = '';
    try {
      const [result, data] = selected
        ? ([await window.api.getHistoricalReport(selected), null] as const)
        : await Promise.all([
            range === 7 ? window.api.getLocalWeeklyReport(language.value) : null,
            window.api.getSessionReview({ period: range, reportsOnly: true, limit: 1 }, language.value),
          ]);
      if (!cancelled) {
        report.value = result;
        review.value = data;
        uiEvent('coach-view', result || data?.count ? 'ok' : 'empty', {
          count: data?.reports.battles, total: data?.total, full: true, version: scan.battlesVersion,
        });
      }
    } catch (e) {
      if (!cancelled) error.value = e instanceof Error ? e.message : 'Could not load the report.';
    } finally {
      if (!cancelled) loading.value = false;
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="page coach">
    <header class="page-head">
      <div class="tools">
        <h2>{{ $t('Coach') }}</h2>
        <div class="tabs" :aria-label="$t('Coach tools')">
          <button :aria-pressed="tab === 'review'" @click="go('review')">{{ $t('Review') }}</button>
          <button :aria-pressed="tab === 'lab'" @click="go('lab')">{{ $t('WN8 / WNX lab') }}</button>
          <button :aria-pressed="tab === 'history'" @click="go('history')">{{ $t('Drill history') }}</button>
        </div>
      </div>
      <div class="tools">
        <select
          v-if="tab === 'review'"
          class="field"
          :aria-label="$t('Review period')"
          :value="week || period"
          @change="selectPeriod"
        >
          <option v-for="range in COACH_PERIODS" :key="range" :value="range">{{ $t(coachLabels[range]) }}</option>
          <optgroup v-if="history.length" :label="$t('Saved reports')">
            <option v-for="h of history" :key="h.isoWeek" :value="h.isoWeek">
              {{ h.isoWeek }} · {{ date.format(h.createdAt) }}
            </option>
          </optgroup>
        </select>
        <button v-if="tab === 'review' && older && !historyFailed" class="action" :disabled="readingHistory" @click="readArchive">
          {{ $t('Load older weeks') }}
        </button>
        <router-link class="btn" to="/tutorials">{{ $t('Guides') }} <Icon name="next" /></router-link>
      </div>
    </header>

    <DrillHistory v-if="tab === 'history'" @train="pendingGoal = $event" @explore="go('review')" />
    <button v-if="run && tab !== 'history'" class="active-run spread" @click="go('history')">
      <b>{{ run.finished ? $t('Completed · ') + date.format(run.battles.at(-1)!.playedAt) : $t('On monitor') }} · <TankLabel :image-key="run.goal.key" :name="run.goal.name" /> · {{ criterion(run.goal) }}</b>
      <span>{{ run.battles.length }}{{ $t('/5 reports') }} <Icon name="next" class="size-4" /></span>
    </button>
    <KeepAlive>
      <Wn8Lab v-if="tab === 'lab'" @train="pendingGoal = $event" />
    </KeepAlive>
      <template v-if="tab === 'review'">
        <div v-if="historyFailed" class="error-line spread" role="alert">
          {{ $t('Saved reports are unavailable.') }} <button class="action" @click="readArchive">{{ $t('Retry') }}</button>
        </div>
        <div v-if="error" class="error-line spread" role="alert">
          {{ $t(error) }} <button class="action" @click="retry++">{{ $t('Retry') }}</button>
        </div>
        <div v-if="loading && !report && !review" class="blank" role="status">{{ $t('Reading battle reports…') }}</div>
        <div v-else-if="!report && !review?.reports.battles && !error && (week || !scan.error)" class="blank">
          <template v-if="week">
            <h3>{{ $t('This saved report is unavailable') }}</h3>
            <button class="btn mt-3" @click="lastWeek">{{ $t('Return to last 7 days') }}</button>
          </template>
          <template v-else>
            <h3>{{ $t('No complete Random Battle reports in this period') }}</h3>
            <p>
              {{ $t('Record all replays in WoT. If you left a Random Battle early, try opening its result in the garage once it ends and scan again.') }}
            </p>
            <div class="tools justify-center mt-4">
              <button class="btn primary" :disabled="scan.scanning" @click="scan.scan()">
                <Icon name="scan" /> {{ $t('Scan replays') }}
              </button>
              <router-link class="btn" to="/settings">{{ $t('Check replay folder') }}</router-link>
            </div>
          </template>
        </div>

        <template v-else-if="report || review?.reports.battles">
          <div v-if="options.length" class="tools findings mb-4">
            <template v-if="options.length > 1">
            <label for="finding" class="metric-label">{{ $t('Explore') }}</label>
            <TankSelect id="finding" :tanks="findings" :model-value="selection.family + '/' + selection.kind + '/' + selection.key"
              @update:model-value="choice = String($event)" />
            </template>
            <span v-if="review?.startedAt && review.endedAt" class="note ml-auto"
              >{{ shortDate.formatRange(review.startedAt, review.endedAt) }} · {{ review.reports.battles }} {{ $noun(review.reports.battles, 'full report') }} / {{ review.total }} {{ $noun(review.total, 'start') }}</span
            >
          </div>
          <div class="overview">
            <section v-if="drill && goal" class="drill">
              <div class="spread">
                <div class="eyebrow">{{ selection.canTrain ? $t('Next five battles') : $t('Observation') }}</div>
                <b><TankLabel :image-key="goal.key" :name="goal.name" :tier="review?.tanks.find(t => t.key === goal?.key)?.tier" /></b>
              </div>
              <h3 class="display">{{ $t(goal.title) }}</h3>
              <p v-if="tankSample && tankSample.starts !== review?.total && selection.family !== 'class'" class="note">
                {{ $t('Full reports for this tank · {0} of {1}', tankSample.recent.battles, tankSample.starts) }}
              </p>
              <p class="dim">{{ $t(drill.reason) }}</p>
              <img
                v-if="goal.kind === 'opening' && selection.canTrain"
                width="430"
                height="170"
                src="../assets/position.svg"
                :alt="$t('Tank using the crest of a ridge for cover')"
              />
              <p>{{ $t(goal.instruction) }}</p>
              <AdviceBasis :battle="selection.evidence[0]" :fact="selection.family === 'highlight' ? drill.reason : undefined"
                :observation="selection.family !== 'highlight' ? $t(selection.detail) : undefined"
                :hypothesis="selection.canTrain ? $t(goal.instruction) : undefined" />
              <template v-if="selection.canTrain">
                <b class="target">{{ criterion(goal) }}</b>
                <p class="note">
                  <template v-if="selection.targetBasis === 'earlier'">{{ $t('The target is your earlier average in this tank and mode.') }}</template>
                  <template v-else-if="selection.targetBasis === 'first-half'">{{ $t('The target comes from the first half of the session.') }}</template>
                  <template v-else-if="selection.targetBasis === 'median'">{{ $t('The target uses your current median.') }}</template>
                  {{ $t('Meet it in at least 4 of your next 5 full reports.') }}
                </p>
                <button class="btn primary" @click="pendingGoal = goal">
                  <Icon name="pin" /> {{ run && !run.finished ? $t('Change drill') : $t('Start drill') }}
                </button>
              </template>
              <button class="action" v-if="custom" @click="pendingGoal = custom">
                {{ selection.canTrain ? $t('Alternative') : $t('Starter drill') }} ·
                {{ custom.kind === 'opening' ? $t('Survive or last 2:00') : criterion(custom) }}
              </button>
              <button v-else-if="!selection.canTrain && period !== 30" class="btn" @click="period = period === 'last' ? 7 : 30">
                {{ $t('Review a longer period') }} <Icon name="next" />
              </button>
              <router-link v-if="relatedGuide" class="action" :to="{ path: '/tutorials', query: { guide: relatedGuide[0] } }">
                {{ $t('Guide ·') }} {{ $t(relatedGuide[1]) }} <Icon name="next" class="size-4" />
              </router-link>
            </section>
            <section v-else-if="report" class="drill">
              <h3 class="eyebrow">{{ week ? $t('Saved focus') : $t('Observation') }}</h3>
              <p class="focus">{{ $t(report.oneThingToFix) }}</p>
              <p v-if="week" class="note">{{ $t('Archived analysis ·') }} {{ report.model }}</p>
              <button v-if="week" class="btn" @click="lastWeek">{{ $t('Return to last 7 days') }} <Icon name="next" /></button>
            </section>

            <div class="evidence">
              <p v-if="report" class="summary">{{ $t(report.summary) }}</p>
              <template v-if="drill && goal">
                <CoachTimeline
                  v-if="selection.canTrain && timeline.length > 1"
                  :key="choice + period"
                  :battles="timeline"
                  :total="selection.timeline?.total"
                  :goal="goal"
                  :highlight="highlight"
                  @focus="highlight = $event"
                  @open="openBattle"
                />
                <div v-if="timelineFailed" role="alert" class="error-line">
                  {{ $t('Examples unavailable.') }}
                  <button class="action" @click="retry++">{{ $t('Retry') }}</button>
                </div>
                <EvidenceList
                  :key="choice"
                  :drill="drill"
                  :highlight="highlight"
                  @open="openBattle"
                  @focus="highlight = $event"
                />
                <details class="basis">
                  <summary>
                    {{
                      selection === options[0] && selection.canTrain ? $t('Why this drill?') : $t('How this was measured')
                    }}
                  </summary>
                  <p>{{ $t(selection.detail) }}</p>
                  <p class="note mt-2" v-if="selection.canTrain">
                    {{ $t('Ranked by the size of the change, how often it repeated and the number of comparable reports. The drill tests one adjustment. A scorecard cannot establish the cause.') }}
                  </p>
                </details>
              </template>
              <div v-if="top" class="spotlight">
                <div>
                  <p class="metric-label">
                    {{ week ? $t('Saved highlight') : review?.count === 1 ? $t('Battle review') : $t('Highest damage') }}
                  </p>
                  <h3 class="section-title"><TankLabel :image-key="top.tankKey" :name="top.tankName" /> · {{ mapLabel(top.mapName) }}</h3>
                </div>
                <div class="tools">
                  <b class="section-title">{{ number(top.damage) }} {{ $t('dmg') }}</b>
                  <span>{{ top.frags }} {{ $noun(top.frags, 'frag') }}</span>
                  <b class="uppercase text-xs" :class="top.result">{{ $t(top.result) }}</b>
                  <button v-if="!week" class="btn" @click="openTop">{{ $t('Debrief') }} <Icon name="next" /></button>
                </div>
              </div>
              <router-link
                v-if="!week"
                class="action justify-self-start"
                :to="{ path: '/', query: { period, reports: '1' } }"
              >
                {{ $t('Review battles in this period') }} <Icon name="next" />
              </router-link>
            </div>
          </div>

          <section v-if="week && report?.commonMistakes.length" class="notes">
            <h3 class="section-title">{{ $t('Patterns to watch') }}</h3>
            <div v-for="(item, i) of report.commonMistakes" :key="i" class="pattern">
              <b>{{ $t(item.pattern) }}</b>
              <p class="dim">{{ $t(item.evidence) }}</p>
              <p>{{ $t(item.fix) }}</p>
            </div>
          </section>
          <div class="breakdown">
            <section v-if="tanks.length">
              <h3 class="section-title">{{ week ? $t('Tank notes') : $t('Damage vs previous week') }}</h3>
              <div v-for="(t, i) of tanks" :key="i" class="entry">
                <b><TankLabel :image-key="t.tankKey" :name="t.tankName" /></b>
                <b :class="{ positive: t.delta.startsWith('+'), negative: /^[-−]/.test(t.delta) }">{{
                  $t(t.delta)
                }}</b>
                <span class="dim">{{ $t(t.reason) }}</span>
              </div>
            </section>
            <section v-if="maps.length">
              <h3 class="section-title">{{ $t('Map notes') }}</h3>
              <div v-for="(m, i) of maps" :key="i" class="entry">
                <b v-if="week">{{ mapLabel(m.mapName) }}</b>
                <router-link
                  v-else
                  class="map-link"
                  :to="{ path: '/', query: { period: 7, reports: 1, map: m.mapName } }"
                >
                  {{ mapLabel(m.mapName) }} <Icon name="next" />
                </router-link>
                <b>{{ Math.round(m.winRate) }}{{ $t('% wins') }}</b>
                <span class="dim">{{ $t(m.tip) }}</span>
              </div>
            </section>
          </div>
        </template>
      </template>
    <DrillDialog v-if="pendingGoal" :show-history="tab !== 'history'" :goal="pendingGoal" @close="pendingGoal = null" @started="go('history')" />
  </div>
</template>

<style scoped>
.coach {
  max-width: 1480px;
  overflow-wrap: anywhere;
}
.btn,
.field,
.action {
  min-height: 44px;
}
.overview {
  display: grid;
  grid-template-columns: minmax(315px, 0.75fr) minmax(0, 1.4fr);
  align-items: start;
  gap: clamp(18px, 2vw, 34px);
}
.drill {
  display: grid;
  background: linear-gradient(160deg, var(--gold-bg), transparent 28%), var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: clamp(16px, 1.7vw, 28px);
  gap: 14px;
}
.drill img {
  width: 100%;
  max-height: 175px;
  object-fit: contain;
  margin: auto;
  background-color: #12171d;
  border-radius: 8px;
}
.drill .target {
  color: var(--fg);
  font-size: 16px;
  border-top: 1px solid var(--line);
  padding-top: 12px;
}
.focus {
  font-size: 19px;
  line-height: 1.5;
}
.evidence {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.summary {
  font-weight: 700;
  font-size: 15px;
  padding-block: 6px;
}
.evidence :deep(.examples) {
  border: 1px solid var(--line);
  padding: var(--panel-pad);
  border-radius: var(--radius);
  background: var(--card);
}
.evidence :deep(.examples > .spread) { margin-bottom: 8px; }
.evidence :deep(.example:last-child) { border-bottom: 0; }
.evidence :deep(.example) { min-height: 52px; }
.active-run {
  border-radius: 8px;
  width: 100%;
  padding: 10px 16px;
  background: var(--gold-bg);
  color: var(--gold);
  margin-bottom: 14px;
  text-align: left;
  min-height: 44px;
}
.findings {
  border-top: 1px solid var(--line);
  padding-top: 14px;
}
.findings .field {
  width: 540px;
  max-width: 100%;
  border-color: transparent;
  padding-left: 8px;
  color: var(--gold);
  background-color: var(--sub);
}
.basis summary {
  cursor: pointer;
  color: var(--gold);
  font-weight: bold;
  min-height: 44px;
  padding-block: 10px;
}
.basis p {
  line-height: 1.55;
}
.spotlight {
  position: relative;
  isolation: isolate;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  padding: var(--panel-pad);
}
.spotlight::before {
  content: '';
  position: absolute;
  inset: 0;
  background: url('../assets/convoy.webp') right 77% / cover no-repeat;
  mask-image: linear-gradient(90deg, transparent 40%, black 89%);
  border-radius: inherit;
  z-index: -1;
}
.spotlight .metric-label { color: var(--gold); }
.spotlight h3 { margin: 6px 0 12px; }
.spotlight .tools { gap: 8px 16px; }
.spotlight .btn {
  background: var(--card);
  margin-left: auto;
}
@media (max-width: 1180px) {
  .spotlight::before { mask-image: linear-gradient(90deg, transparent 62%, black); }
}
.notes,
.breakdown {
  margin-top: 28px;
}
.pattern,
.entry {
  display: grid;
  gap: 16px;
  border-bottom: 1px solid var(--line);
  padding-block: 14px;
}
.pattern {
  grid-template-columns: minmax(155px, 0.65fr) minmax(0, 1fr) minmax(0, 1.5fr);
}
.breakdown {
  display: flex;
  flex-wrap: wrap;
  gap: 28px 42px;
}
.breakdown section {
  flex: 1 1 400px;
}
.entry {
  grid-template-columns: 1fr auto;
  gap: 4px 12px;
}
.entry span {
  grid-column: 1 / -1;
}
.map-link {
  display: flex;
  gap: 8px;
  align-items: center;
  color: var(--gold);
  font-weight: bold;
  width: fit-content;
  min-height: 44px;
  margin-block: -11px;
}
.map-link:hover {
  text-decoration: underline;
}
@media (max-width: 899px) {
  .overview {
    grid-template-columns: minmax(0, 1fr);
  }
  .drill img {
    max-height: 125px;
  }
  .pattern {
    grid-template-columns: 1fr;
    gap: 6px;
  }
}
@media (max-height: 780px) {
  .evidence,
  .drill {
    gap: 11px;
  }
  .drill img {
    max-height: 108px;
  }
}
@media (max-height: 630px) {
  .drill img {
    display: none;
  }
  .drill {
    gap: 8px;
    padding: 12px;
    font-size: 13px;
  }
  .drill h3 {
    font-size: 24px;
  }
  .findings {
    padding-block: 0;
    margin-bottom: 10px;
  }
}
</style>
