<script setup lang="ts">
import BattleNotes from './BattleNotes.vue';
import { adviceEditor } from '../stores/notebook';
import AdviceBasis from './AdviceBasis.vue';
import TankTier from './TankTier.vue';
import MasteryBadge from './MasteryBadge.vue';
import WnxValue from './WnxValue.vue';
import { mapLabel, language } from '../i18n';
import Icon from './Icon.vue';
import TankThumbnail from './TankThumbnail.vue';
import { uiEvent } from '../diagnostics';
import { battleCoachHint, battleStatus, battleTimeParts, hasBattleCoach, isCoachBattle, type BattleView } from '../utils/battleStatus';
import { useScanStore } from '../stores/scan';
import { canReadBattleMap, canReadRecordingEvents, validLifetime } from '../../shared/utils/training';
import { openingReturn } from '../../shared/utils/firing-position';
import { provide, ref, shallowRef, watch, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import type { BattleMapResult } from '../../shared/types/battle-map';
import type { RecordedEventKind } from '../../shared/utils/replay-timeline';
import type { BattleRecord, BattleDebrief } from '../../shared/types';
import type { Goal } from '../../shared/types/drill';
import { ratingHint, wn8Label, number, signed, clock, date, duration, wnxDescription } from '../utils/format';
import { masteryLabel } from '../utils/tankDisplay';
import { attemptLabel, completion, isReport } from '../utils/drill';
import CoachShooting from './CoachShooting.vue';
import CoachLesson from './CoachLesson.vue';
import ReplayContext from './ReplayContext.vue';
import ReplayMap from './ReplayMap.vue';
import ReplayTimeline from './ReplayTimeline.vue';
import { provideBattleIcons } from '../composables/useBattleIcons';
import RecordingLog from './RecordingLog.vue';

const scan = useScanStore();
const props = defineProps<{
  battle: BattleRecord;
  initialView?: BattleView;
  savedAttempt?: { battle: BattleRecord; goal: Goal };
}>();
defineEmits<{ back: [] }>();
const group = computed(() => props.battle.counterGroup);
async function retry() {
  await scan.scan(false, true);
}
const archived = ref<BattleDebrief | null>(null);
const report = ref<BattleDebrief | null>(null);
const error = ref('');
const pending = computed(() => props.battle.result === 'incomplete');
const full = computed(() => isReport(props.battle));
const eligible = computed(() => hasBattleCoach(props.battle));
const heading = ref<HTMLHeadingElement>();
const icons = provideBattleIcons(() => props.battle.tankKey);
const highlighted = ref<number>();
onMounted(() => heading.value?.focus({ preventScroll: true }));
const playback = ref<InstanceType<typeof ReplayTimeline>>();
type ReportView = BattleView | 'timeline';
const view = ref<ReportView>(eligible.value ? props.initialView ?? 'coach' : 'stats');
const coaching = computed(() => eligible.value && view.value === 'coach');
const hasRecording = computed(() => canReadBattleMap(props.battle));
const readEvents = computed(() => canReadRecordingEvents(props.battle) || hasRecording.value);
const map = shallowRef<BattleMapResult>();
const battleTitle = computed(() => {
  const model = map.value?.status === 'ready' && map.value.playerModel;
  return (model || props.battle.tankName) + ' · ' + mapLabel(props.battle.mapName);
});
const canPlay = computed(() => map.value?.status === 'ready');
const timeline = computed(() => (hasRecording.value || canPlay.value) && view.value === 'timeline');
function switchView(next: ReportView) {
  if (next === view.value) return;
  highlighted.value = undefined;
  view.value = next;
  heading.value?.closest('main')?.scrollTo(0, 0);
}
async function watchEvent(kind: 'hit' | RecordedEventKind, index: number) {
  if (!canPlay.value) return;
  switchView('timeline');
  await nextTick();
  playback.value?.showEvent(kind, index);
}
const events = computed(() => map.value && 'events' in map.value ? map.value.events : undefined);
const replayMap = ref<InstanceType<typeof ReplayMap>>();
const notes = ref<InstanceType<typeof BattleNotes>>();
const location = computed(() => timeline.value ? playback.value?.location : coaching.value ? replayMap.value?.location : undefined);
provide(adviceEditor, text => notes.value?.edit(text));
const opening = computed(() => map.value?.status === 'ready' ? openingReturn(map.value) : undefined);
const split = computed(() => !timeline.value && (coaching.value
  ? map.value?.status === 'ready'
  : !!report.value?.context?.opponents.length));
const incomingLesson = computed(() => !!report.value?.lesson?.topic);
const baseline = computed(() => !report.value?.lesson ? report.value?.comparison : undefined);
const extra = computed(() => {
  const d = report.value;
  if (!d) return [];
  return [...d.wentWrong, ...d.wentWell, ...d.tips.slice(1)]
    .filter(line => line !== baseline.value && line !== d.lesson?.focus);
});
const mapMessages = {
  events: 'Recorded events are available without map playback.',
  missing: 'The original replay file is needed to show your route. Your saved results are still available.',
  unsupported: 'This recording does not provide a route we can verify.',
  'map-missing': 'To display the map, select the replays folder inside your WoT installation in Settings.',
  unavailable: 'The map could not be loaded. Your battle statistics are still available.',
};
const arena = () => props.battle.arenaId;
const revision = () => props.battle.updatedAt;
let request = 0;
let reading = false;
watch([arena, revision, () => props.battle.source], () => {
  ++request;
  reading = false;
  map.value = undefined;
});
onBeforeUnmount(() => { ++request; });
// Switching tabs must not restart an in-flight read or unmount the map.
watch([arena, revision, () => props.battle.source, readEvents], async ([arenaId]) => {
  if (reading || map.value || !readEvents.value) return;
  const id = ++request;
  const start = performance.now();
  reading = true;
  try {
    const data = await window.api.getBattleMap(arenaId);
    if (id !== request) { uiEvent('map-view', 'cancel'); return; }
    map.value = data;
    uiEvent('map-view', data.status === 'ready' || data.status === 'events' ? 'ok' : data.status === 'unavailable' ? 'error' : 'empty', {
      durationMs: Math.round(performance.now() - start), match: arena() === arenaId,
      count: data.status === 'ready' ? data.route.length : undefined,
    });
  } catch {
    uiEvent('map-view', id === request ? 'error' : 'cancel');
    if (id === request) map.value = { status: 'unavailable' };
  } finally {
    if (id === request) reading = false;
  }
}, { immediate: true });
watch([arena, view], () => {
  uiEvent('report-open', 'ok', { modal: timeline.value ? 'map' : coaching.value ? 'coach' : 'stats',
    full: full.value, version: scan.battlesVersion });
}, { immediate: true });
const source = computed(() => {
  if (pending.value) return 'Replay without final results';
  if (props.battle.statsEstimated)
    return props.battle.source === 'dossier' ? 'Estimate from local counters' : 'Estimate from Wargaming counters';
  return props.battle.source === 'report' ? 'Full garage report' : 'Full replay report';
});
const corrections = computed(() => {
  if (!props.savedAttempt) return [];
  const { battle: saved, goal } = props.savedAttempt;
  const current = props.battle;
  const status = (b: BattleRecord) => {
    const met = completion(b, goal);
    return met == null ? 'Unscored' : met ? 'Met' : 'Missed';
  };
  const values = [
    ['Attempt', status(saved), status(current)],
    ['Damage', number(saved.damage), full.value ? number(current.damage) : '—'],
    ['Assist', number(saved.assist), full.value ? number(current.assist) : '—'],
  ];
  if (goal.kind !== 'damage' && goal.kind !== 'assist') {
    const labels = { opening: 'Time alive', accuracy: 'Hits / shots', penetration: 'Pens / hits' };
    values.push([labels[goal.kind], attemptLabel(saved, goal), full.value ? attemptLabel(current, goal) : '—']);
  }
  return values.filter(([, before, after]) => before !== after);
});
watch(
  [arena, revision, () => props.battle.source, language],
  async (_, __, cleanup) => {
    const b = props.battle;
    const start = performance.now();
    let stale = false;
    cleanup(() => {
      stale = true;
    });
    report.value = null;
    error.value = '';
    archived.value = null;
    void window.api
      .getSavedBattleDebrief(b.arenaId)
      .then((saved) => {
        if (!stale) archived.value = saved;
      })
      .catch(() => {});
    if (!eligible.value) return;
    try {
      const result = await window.api.getLocalBattleDebrief(b.arenaId, language.value);
      if (stale) return;
      if (result.rowId !== b.id) {
        error.value = 'The current battle report is unavailable.';
        return;
      }
      report.value = result;
    } catch (e) {
      if (!stale) error.value = e instanceof Error ? e.message : String(e);
    } finally {
      if (stale) uiEvent('report-view', 'cancel');
      else uiEvent('report-view', error.value ? 'error' : 'ok', {
        modal: coaching.value ? 'coach' : 'stats', full: full.value,
        match: report.value?.rowId === props.battle.id,
        durationMs: Math.round(performance.now() - start),
      });
    }
  },
  { immediate: true },
);
const lines = computed(() => {
  const b = props.battle;
  const core: (string | number)[][] = pending.value ? [] : [
    ['Damage', number(b.damage)],
    ['Assist', number(b.assist)],
    ['Frags', b.kills],
    ['WN8', wn8Label(b.wn8)],
    ['WNX', b.wnx ?? '—'],
  ];
  if (full.value) core.push(['XP', number(b.xp)]);
  if (b.stunAssist != null && (b.stunAssist || b.tankType === 'SPG')) core.push(['Stun assistance in WNX', number(b.stunAssist)]);
  if (!pending.value) core.push(['Spotted', b.spotted], ['Defence points', b.droppedCapture]);
  const combat = full.value ? b : b.counterDetails?.combat;
  const { alive, total } = battleTimeParts(b);
  if ((!eligible.value || !validLifetime(b)) && (full.value || alive !== '—' || total !== '—'))
    core.push(['Time alive', alive], ['Duration', total]);
  if (full.value || b.statsEstimated) core.push(['Outcome', b.survived ? 'Survived' : 'Destroyed']);
  if (combat) core.push(
    ['Shots / hits / pens', `${combat.shots} / ${combat.hits} / ${combat.pens}`],
    ['Blocked', combat.damageBlocked == null ? '—' : number(combat.damageBlocked)],
    ['Received', number(combat.damageReceived)],
  );
  if (full.value) core.push(
    ['Gross credits', number(b.credits)],
    ['Repairs', number(b.repairCost)],
    ...(b.ammoCost != null && b.consumableCost != null
      ? [['Ammunition', number(b.ammoCost)], ['Consumables', number(b.consumableCost)]]
      : [['Other costs', number(b.credits - b.repairCost - b.netCredits)]]),
    ['Net credits', signed(b.netCredits)],
  );
  else {
    if (b.counterDetails) core.push(['Tank XP change', number(b.counterDetails.xp)]);
    if (b.localDetails?.credits != null && b.localDetails.netCredits != null) core.push(
      ['Gross credits', number(b.localDetails.credits)], ['Net credits', signed(b.localDetails.netCredits)],
    );
  }
  return core;
});
</script>
<template>
  <article data-battle-report class="battle" :class="{ timeline }">
    <header>
      <slot name="navigation" />
      <button class="action back" @click="$emit('back')">
        <Icon name="next" class="rotate-180" />{{ $t('Back') }}
      </button>
      <TankThumbnail v-if="(battle.vehicleCount ?? 1) === 1" :image-key="battle.tankKey"
        :type="battle.tankType" :contour="icons.contour" />
      <h2 ref="heading" tabindex="-1" class="section-title" :title="battleTitle">
        <TankTier v-if="(battle.vehicleCount ?? 1) === 1" :image-key="battle.tankKey" :tier="battle.tankTier" :tank-id="battle.tankId" />
        {{ battleTitle }}
      </h2>
      <BattleNotes ref="notes" :battle="battle" :location="location" @editing="playback?.pause()" />
      <MasteryBadge :rank="battle.markOfMastery" :size="32" />
      <div v-if="eligible || canPlay" class="tabs segmented" role="group" :aria-label="$t('Reports')">
        <button :aria-pressed="!coaching && !timeline" @click="switchView('stats')"><Icon name="session" />{{ $t('Statistics') }}</button>
        <button v-if="eligible" :aria-pressed="coaching" @click="switchView('coach')"><Icon name="coach" />{{ $t('Coach report') }}</button>
        <button v-if="hasRecording || canPlay" :aria-pressed="timeline" @click="switchView('timeline')"><Icon name="map" />{{ $t('Battle timeline') }}</button>
      </div>
    </header>
    <div class="body" :class="{ split, coaching }">
      <aside v-show="split">
        <ReplayContext v-if="!coaching && !timeline && report?.context" :context="report.context" :duels="events?.duels" :highlighted="highlighted" stats-only />
        <div v-if="map?.status === 'ready' && (report || error)" v-show="coaching">
          <ReplayMap ref="replayMap" :key="battle.arenaId + ':' + battle.updatedAt" :map="map" :visible="coaching" :prefer-incoming="incomingLesson" @watch="watchEvent" />
        </div>
      </aside>
      <div class="details">
        <ReplayTimeline ref="playback" v-if="map?.status === 'ready'" v-show="timeline" :map="map" :visible="timeline" :key="battle.arenaId + ':' + battle.updatedAt" />
        <RecordingLog v-if="timeline && map?.status === 'events'" :events="map.events" :combat="full ? battle : undefined" :playable="false" />
        <div v-else-if="timeline && map?.status !== 'ready'" class="map-status py-4" role="status">
          <p>{{ map ? $t(mapMessages[map.status]) : $t('Reading the route and shots from your replay…') }}</p>
          <button v-if="map" class="action" @click="switchView('stats')">{{ $t('Statistics') }} <Icon name="next" /></button>
        </div>
        <template v-if="!timeline">
          <div class="spread result">
            <b class="uppercase" :class="battle.result"
              >{{ $t(battleStatus(battle, scan.lastScan || Date.now())) }}
              {{ battle.markOfMastery ? ' · ' + $t(masteryLabel(battle.markOfMastery)) : '' }}</b
            >
            <span>{{ $t('Played') }} {{ date.format(battle.playedAt) }} · {{ clock.format(battle.playedAt) }}</span>
          </div>
          <p class="note mt-1">
            {{
              battle.bonusType === 1
                ? $t('Random battle')
                : battle.bonusType == null
                  ? $t('Unknown mode')
                  : $t(battle.battleType) || $t('Other mode')
            }}
            ·
            {{ $t(source) }}
            <span v-if="battle.updatedAt"> {{ $t('· Updated') }} {{ date.format(battle.updatedAt) }} · {{ clock.format(battle.updatedAt) }}</span>
          </p>
          <p v-if="(battle.vehicleCount ?? 1) > 1" class="note mt-1">
            {{ $t('Totals across') }} {{ battle.vehicleCount }} {{ $t('vehicles. Excluded from Random Battle ratings and training.') }}
          </p>
          <section v-if="pending" class="my-4 border-y border-line py-3">
            <template v-if="group">
              <h4 class="eyebrow">{{ group.source === 'wg' ? $t('Wargaming counters') : $t('Local counters') }} · {{ group.count }} {{ $noun(group.count, 'battle') }}</h4>
              <p class="note">{{ date.formatRange(group.first, group.last) }} · {{ clock.format(group.first) }} – {{ clock.format(group.last) }}</p>
              <p class="mt-2">{{ group.wins }} {{ $t('W ·') }} {{ group.losses }} {{ $t('L ·') }} {{ group.draws }} {{ $t('D') }}</p>
              <p>{{ number(group.damage) }} {{ $t('damage ·') }} {{ number(group.assist) }} {{ $t('assist ·') }} {{ group.kills }} {{ $noun(group.kills, 'frag') }}</p>
              <p class="mt-2">{{ $t('These totals cover all missing reports in this group. Individual results are unknown.') }}</p>
              <p class="note">{{ group.included ? $t('Included once in the combined totals. Excluded from training.') : $t('This group is not included in the current totals.') }}</p>
              <router-link
                v-if="!group.included"
                class="action"
                :to="{ path: '/', query: { period: 'all', tank: battle.tankKey } }"
              >{{ $t('Open the group in all Random Battles') }} <Icon name="next" /></router-link>
            </template>
            <p v-else>{{ $t('This replay has no final result. This can happen when you leave before the battle ends.') }}</p>
          </section>
          <RecordingLog v-if="events && (!coaching || map?.status === 'events')" :events="events"
            :combat="full ? battle : undefined" :playable="canPlay" @watch="watchEvent" @highlight="highlighted = $event" />
          <p v-else-if="readEvents && !coaching && !map" class="note my-4" role="status">{{ $t('Reading event times from the replay…') }}</p>
          <p v-else-if="readEvents && !coaching && map && map.status !== 'ready'" class="note my-4">
            {{ $t('No shot or damage times could be verified.') }}
          </p>
          <section v-if="corrections.length" class="my-4">
            <h4 class="eyebrow mb-2">{{ $t('Report updated since this drill') }}</h4>
            <table class="data-table">
              <thead><tr><th>{{ $t('Metric') }}</th><th>{{ $t('Saved attempt') }}</th><th>{{ $t('Latest report') }}</th></tr></thead>
              <tbody>
                <tr v-for="[label, saved, current] in corrections" :key="label">
                  <th scope="row">{{ $t(label) }}</th>
                  <td>{{ $t(saved) }}</td>
                  <td>{{ $t(current) }}</td>
                </tr>
              </tbody>
            </table>
            <p class="note mt-2">{{ $t('The completed drill keeps its original score.') }}</p>
          </section>
          <section v-if="coaching" class="coach-report my-4 border-y border-line py-3" aria-live="polite">
            <p v-if="error" class="negative">{{ $t(error) }}</p>
            <template v-else-if="report">
              <CoachLesson v-if="report.lesson" :lesson="report.lesson" :fact="report.summary" :observation="report.comparison">
                <template v-if="incomingLesson && map?.status === 'ready' && map.incoming.length">
                  <button v-if="replayMap && !replayMap.receiving" class="action chosen !px-0 justify-self-start" @click="replayMap.showIncoming()">
                    <Icon name="coach" />{{ $t('Show incoming hits') }} <Icon name="next" />
                  </button>
                  <p class="note" v-if="report.lesson.topic === 'unseen'">
                    {{ $t('The replay cannot identify which hits came from unseen enemies.') }}
                  </p>
                </template>
              </CoachLesson>
              <template v-else>
                <AdviceBasis :fact="report.summary" :observation="report.comparison || report.tips[0]" />
                <p v-if="baseline" class="comparison">{{ baseline }}</p>
                <p v-if="report.tips[0]" class="font-bold">{{ $t(report.tips[0]) }}</p>
              </template>
              <p v-if="map?.status === 'ready' && map.partial" class="note mt-2">
                {{ $t('Your route comes from the replay and the result from the garage. Enemy firing positions are unconfirmed.') }}
              </p>
              <details v-if="opening" class="more">
                <summary>{{ $t('Your opening route') }}</summary>
                <p>{{ $t('You drove about {0} m before your first shot at {1}. You fired just {2} m from your starting point.', number(opening.distance), duration(opening.time), opening.offset) }}</p>
                <p class="mt-1">{{ $t('If you plan to defend {0} again, try taking up position there right away so you can support your team sooner.', opening.sector) }}</p>
                <AdviceBasis replay :fact="opening.sector + ' · ' + duration(opening.time) + ' · ' + number(opening.distance) + ' m'"
                  :hypothesis="$t('If you plan to defend {0} again, try taking up position there right away so you can support your team sooner.', opening.sector)" />
                <button v-if="replayMap && !replayMap.showingOpening" class="action !px-0" @click="replayMap.showOpening()">
                  {{ $t('Show first shot on map') }} <Icon name="next" />
                </button>
              </details>
              <ReplayContext v-if="report.context" :context="report.context" :duels="events?.duels" :hide-unseen="report.lesson?.topic === 'unseen'" />
              <details v-if="report.shooting?.length || extra.length" class="more comparisons">
                <summary>{{ $t('Shooting and comparisons') }}</summary>
                <CoachShooting :rates="report.shooting" />
                <ul class="space-y-1">
                  <li v-for="line in extra" :key="line" :class="{ positive: report.wentWell.includes(line) }">{{ $t(line) }}</li>
                </ul>
              </details>
            </template>
            <p v-else>{{ $t('Reading the report…') }}</p>
          </section>
          <dl v-if="!coaching && lines.length" class="battle-stats grid grid-cols-3 my-4">
            <div
              v-for="[key, value] of lines"
              :key="key"
              :class="{ core: ['Damage', 'Assist', 'Frags'].includes(String(key)) }"
              :title="key === 'WNX' ? $t(wnxDescription) : key === 'WN8' ? ratingHint('WN8', battle.wn8 != null && battle.statsEstimated) : undefined"
            >
              <dt class="note">{{ $t(String(key)) }}</dt>
              <dd class="font-bold">
                <WnxValue v-if="key === 'WNX'" :value="battle.wnx" :fallback="battle.wnxFallback" :estimated="battle.statsEstimated" />
                <template v-else>{{ typeof value === 'string' ? $t(value) : value }}</template>
              </dd>
            </div>
          </dl>
        </template>
        <div id="shot-analysis" v-show="coaching" />
        <template v-if="!timeline">
          <div v-if="eligible && validLifetime(battle)" class="my-4">
            <div class="spread">
              <b>{{ duration(battle.lifeTime) }} {{ $t('alive') }}</b>
              <span>{{ duration(battle.duration) }} {{ $t('battle') }}</span>
            </div>
            <div class="bg-sub h-2 my-2">
              <div class="h-full bg-gold" :style="{width: battle.lifeTime / battle.duration * 100 + '%'}" />
            </div>
          </div>
          <p v-if="!coaching && error" class="negative">{{ $t(error) }}</p>
          <p v-if="!coaching && report?.context && !split && report.context.unseen != null" class="note">
            {{ $t('HP lost to unseen enemies · {0}', number(report.context.unseen)) }}
          </p>
          <p v-if="!eligible" class="note">{{ $t(battleCoachHint(battle, scan.lastScan || Date.now())) }}</p>
          <p v-if="coaching && hasRecording && !map" class="note" role="status">{{ $t('Reading the route and shots from your replay…') }}</p>
          <p v-if="coaching && !validLifetime(battle)" class="map-status note">
            {{ $t('The report lacks a reliable survival time, so the route cannot be verified.') }}
          </p>
          <p v-if="coaching && map && map.status !== 'ready'" class="map-status note">{{ $t(mapMessages[map.status]) }}</p>
          <section v-if="pending || battle.statsEstimated" class="my-4 border-t border-line pt-3 space-y-1">
            <p v-if="battle.localDetails?.lifeSource === 'dossier'" class="note">
              {{ $t('Time alive comes from the change in this vehicle’s lifetime counter.') }}
            </p>
            <p v-if="battle.localDetails?.lifeSource === 'log' || battle.localDetails?.duration" class="note">
              {{ $t('~ marks times estimated from the game clock and local events.') }}
            </p>
            <p v-if="battle.localDetails?.durationLimit" class="note">
              {{ $t('≤ marks an upper limit. The battle had already ended when WoT updated the counters.') }}
            </p>
            <p v-if="battle.localDetails?.netCredits != null" class="note">
              {{ $t('Credits come from this vehicle’s session totals. Only full reports count towards the economy summary.') }}
            </p>
            <p v-if="battle.counterDetails?.combat && 'wgBaseline' in battle.counterDetails.combat" class="note">
              {{ $t('Shooting and damage received use matching starting totals from Wargaming.') }}
            </p>
            <p class="note">{{ $t('Each scan checks local files for more details. A full report replaces these values automatically.') }}</p>
            <p v-if="isCoachBattle(battle)" class="font-bold">{{ $t('After the battle ends, try opening its result in the WoT garage and scan again.') }}</p>
            <button class="btn mt-2" :disabled="scan.scanning" @click="retry">{{ $t('Retry scan') }}</button>
            <router-link class="action" to="/settings#diagnostics">{{ $t('Diagnostics') }} <Icon name="next" /></router-link>
            <p v-if="scan.error" class="negative" role="alert">{{ $t(scan.error) }}</p>
          </section>
          <details v-if="archived && (coaching || !eligible)" class="mt-4 border-t border-line pt-3">
            <summary class="cursor-pointer text-gold">
              {{ $t('Saved debrief ·') }} {{ date.format(archived.generatedAt) }} · {{ archived.model }}
            </summary>
            <p class="mt-2">{{ archived.summary }}</p>
            <ul class="list-disc ml-5">
              <li v-for="line of [...archived.wentWell, ...archived.wentWrong, ...archived.tips]" :key="line">
                {{ $t(line) }}
              </li>
            </ul>
          </details>
          <router-link v-if="battle.tankId" :to="'/tanks/' + battle.tankId" class="btn mt-4"
            >{{ $t('View') }} {{ battle.tankName }} <Icon name="next" class="size-4" /></router-link
          >
        </template>
      </div>
    </div>
  </article>
</template>
<style scoped>
.battle {
  --side: clamp(16px, 2.4vw, 40px);
  --gap: clamp(18px, 2.2vw, 36px);
  --top: 76px;
  min-height: 100%;
  max-width: 1680px;
  margin: auto;
  padding: 0 var(--side) 20px;
}
header {
  position: sticky;
  z-index: 3;
  top: 0;
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 60px;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
  margin-bottom: 16px;
}
.thumbnail { width: 84px; height: 52px; }
.tank-tier { font-size: .82em; }
@media (max-width: 1090px), (max-height: 650px) { .thumbnail { width: 64px; height: 40px; } }
@media (max-width: 480px) { .thumbnail { display: none; } }
header h2 { outline: none; margin-right: auto; overflow-wrap: anywhere; }
.back { padding-left: 0; min-height: 44px; }
.body { max-width: 800px; margin-inline: auto; }
.split, .timeline .body { max-width: none; }
.split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); align-items: start; }
.split:not(.coaching) { max-width: 1320px; }
.split:not(.coaching) aside { order: 1; }
.split.coaching { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); max-width: 1420px; }
.details, aside { min-width: 0; overflow-wrap: anywhere; }
@media (min-width: 951px) {
  header .tabs { flex: none; flex-wrap: nowrap; }
  header h2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .split.coaching aside { position: sticky; top: var(--top); }
}
.map-status { padding: 16px; border-left: 3px solid var(--gold); background: var(--sub); }
@media (max-width: 950px) {
  header { gap: 0 12px; flex-wrap: wrap; margin-bottom: 12px; }
  header h2 { flex: 1; }
  header .tabs { width: 100%; }
  .tabs button { flex: 1; }
  .split, .split.coaching { grid-template-columns: minmax(0, 1fr); max-width: 720px; }
}
@media (max-height: 650px) and (min-width: 951px) {
  .battle { --top: 56px; padding-bottom: 4px; }
  header { min-height: 48px; margin-bottom: 8px; }
  header h2 { font-size: 20px; }
}
.more { border-top: 1px solid var(--line); margin-top: 10px; }
.more summary { color: var(--gold); cursor: pointer; font-weight: bold; padding-block: 10px; }
.comparison { border-left: 3px solid var(--gold); background: var(--sub); padding: 10px 12px; margin-bottom: 12px; }
.result > b { font: 800 24px/1.1 var(--display); }
.result > span { color: var(--muted); font-size: 13px; }
.battle-stats {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  overflow: hidden;
}
.battle-stats div { padding: 10px clamp(8px, 1.15vw, 18px); }
.battle-stats div:nth-child(n+4) { border-top: 1px solid var(--line); }
.battle-stats .core { background: var(--table-head); }
.battle-stats dd { overflow-wrap: anywhere; font-size: 16px; }
.core dd { font: 800 clamp(28px, 2.5vw, 40px)/1.2 var(--display); }
.tabs button { min-height: 44px; }
@media (max-width: 600px) {
  .tabs { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; align-items: stretch; }
  .tabs button { padding: 2px; font-size: 12px; line-height: 1.25; }
  .tabs svg { display: none; }
}
</style>
