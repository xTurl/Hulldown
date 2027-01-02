<script setup lang="ts">
import AdviceBasis from './AdviceBasis.vue';
import TankLabel from './TankLabel.vue';
import TankTier from './TankTier.vue';
import Icon from './Icon.vue';
import TankThumbnail from './TankThumbnail.vue';
import { earlyExit } from '../../shared/utils/training';
import { computed, ref, onDeactivated } from 'vue';
import type { BattleRecord, SessionReview } from '../../shared/types';
import EvidenceList from './EvidenceList.vue';
import { isReport, recommendation, type Drill, type Goal } from '../utils/drill';
import DrillDialog from './DrillDialog.vue';
import { number, date, signed } from '../utils/format';
import { useGoal } from '../composables/useGoal';
import PanelDialog from './PanelDialog.vue';
import EndDrill from './EndDrill.vue';
import DrillProgress from './DrillProgress.vue';
const props = defineProps<{ review: SessionReview; monitor?: boolean }>();
const emit = defineEmits<{ open: [b: BattleRecord]; select: [key: string] }>();
const drill = computed(() => recommendation(props.review));
const tankSample = computed(() => {
  const d = drill.value;
  if (!d || d.insight?.family === 'class') return null;
  const starts = props.review.tanks.find(t => t.key === d.goal.key)?.starts;
  const reports = props.review.comparisons.find(t => t.key === d.goal.key)?.recent.battles;
  return starts && reports && starts !== props.review.total ? { reports, starts } : null;
});
const { pin, run, error, refresh } = useGoal();
const examples = ref<Drill | null>(null);
const exampleCount = computed(
  () => drill.value?.insight?.evidenceIds.length ?? drill.value?.evidence.length ?? 0,
);
const pendingGoal = ref<Goal | null>(null);
const latest = computed(() => props.review.chart.at(-1));
const firstReport = computed(() => props.review.total === 1 && latest.value && isReport(latest.value));
const baseline = computed(() => props.review.comparisons[0]?.baseline);
const early = computed(() => {
  const b = latest.value;
  return b && earlyExit(b);
});
const otherTank = computed(() => {
  const b = latest.value,
    g = pin.value;
  return (
    b && g && b.playedAt >= run.value!.since && (b.tankKey !== g.key || (g.mode && b.battleType !== g.mode))
  );
});
const trainable = computed(() => drill.value && drill.value.insight?.canTrain !== false);
const title = computed(() => {
  const d = drill.value;
  if (d?.insight?.family === 'opening' && d.insight.direction === 'down')
    return 'Pick a way back to cover before firing.';
  return d?.goal.title;
});
function showExamples() {
  const d = drill.value;
  if (!d) return;
  if (!run.value && exampleCount.value === 1 && d.evidence[0]) emit('open', d.evidence[0]);
  else examples.value = d;
}
const recent = computed(() =>
  [...props.review.comparisons].sort((a, b) => b.recent.battles - a.recent.battles).slice(0, 5),
);
onDeactivated(() => {
  examples.value = null;
  pendingGoal.value = null;
});
</script>
<template>
  <aside :class="{ monitor }">
    <div v-if="error" class="error-line">
      {{ $t(error) }} <button class="action" @click="refresh">{{ $t('Retry') }}</button>
    </div>
    <section v-if="run" class="lesson active">
      <div class="spread">
        <h3 class="eyebrow">
          {{
            run.finished
              ? $t('Completed · ') + date.format(run.battles.at(-1)!.playedAt)
              : $t('Active drill')
          }}
        </h3>
        <router-link class="action" to="/coach?tab=history">{{ $t('History') }} <Icon name="next" class="size-4" /></router-link>
      </div>
      <h4 v-if="!monitor" class="display">{{ $t(run.goal.title) }}</h4>
      <p v-if="otherTank && !run.finished" class="text-gold mb-1">
        {{ $t('Waiting for') }} {{ run.goal.name }}{{ run.goal.mode ? ' · ' + $t(run.goal.mode) : '' }}
      </p>
      <DrillProgress :run="run" :compact="monitor" />
      <p v-if="monitor && !run.finished" class="note mt-2">{{ $t('Exit Monitor to return. Your drill stays active.') }}</p>
      <p v-if="!run.finished && !otherTank" class="mt-2 dim">{{ $t(run.goal.instruction) }}</p>
      <div v-if="!monitor" class="spread mt-2">
        <button
          v-if="run.finished && run.goal.target > 0"
          class="action"
          @click="pendingGoal = { ...run.goal, scenario: undefined }"
        >
          {{ run.goal.scenario ? $t('Repeat threshold') : $t('Repeat drill') }}
        </button>
        <router-link v-else-if="!run.finished" class="action" to="/monitor">{{ $t('Open monitor') }} <Icon name="next" class="size-4" /></router-link>
        <EndDrill :run="run" />
      </div>
    </section>
    <section v-else-if="firstReport && baseline?.battles && latest" class="lesson">
      <h3 class="metric-label">{{ $t('This tank · Prior') }} {{ baseline.battles }}</h3>
      <h4 class="display">{{ signed(latest.damage - baseline.avgDamage) }} {{ $t('damage') }}</h4>
      <p class="dim">
        {{ signed(latest.assist - baseline.avgAssist) }} {{ $t('assist · Compared with your earlier averages of') }}
        {{ number(baseline.avgDamage) }} {{ $t('and') }} {{ number(baseline.avgAssist) }}.
      </p>
    </section>
    <section v-else-if="firstReport" class="lesson">
      <h3 class="metric-label">{{ early ? $t('Next battle') : $t('First report') }}</h3>
      <h4 class="display">
        {{ early ? $t('Before firing, check your way back to cover.') : $t('Your first reference point') }}
      </h4>
      <p class="dim">{{ $t('One battle is too soon to judge a pattern. Compare a few more in this tank.') }}</p>
    </section>
    <section v-else-if="drill" class="lesson">
      <h3 class="metric-label truncate" :title="drill.goal.name">
        {{ trainable ? $t('Next battle') : $t('Observation') }} · <TankLabel :image-key="drill.goal.key" :name="drill.goal.name" />
      </h3>
      <h4 class="display">{{ $t(title) }}</h4>
      <p v-if="!monitor || !trainable" class="dim" :class="{ explanation: trainable }">{{ $t(drill.reason) }}</p>
      <p v-else-if="drill.goal.kind !== 'opening'" class="dim">{{ $t(drill.goal.instruction) }}</p>
      <AdviceBasis v-if="drill.insight" :battle="drill.evidence[0]" :fact="drill.insight.family === 'highlight' ? drill.reason : undefined"
        :observation="drill.insight.family !== 'highlight' ? $t(drill.insight.detail) : undefined"
        :hypothesis="trainable ? $t(drill.goal.instruction) : undefined" />
      <p v-if="tankSample" class="note mt-2">
        {{ $t('Full reports for this tank · {0} of {1}', tankSample.reports, tankSample.starts) }}
      </p>
      <p v-else-if="review.reports.battles < review.total" class="note mt-2">
        {{ $t('Full reports available to the coach · {0} of {1}', review.reports.battles, review.total) }}
      </p>
      <div class="tools mt-2">
        <button v-if="trainable" class="btn primary" @click="pendingGoal = drill.goal">{{ $t('Try 5 battles') }}</button>
        <button v-if="exampleCount" class="action" @click="showExamples">
          {{ exampleCount === 1 ? $t('Review battle') : $t('See why') }} <Icon name="next" class="size-4" />
        </button>
      </div>
    </section>
    <section v-else-if="!review.reports.battles && review.total" class="lesson">
      <h3 class="metric-label">{{ $t('Local coach') }}</h3>
      <p class="dim mt-2">{{ $t('The coach needs a full report. Session totals can include counter estimates.') }}</p>
    </section>
    <section v-else-if="!monitor && !firstReport && review.reports.battles" class="lesson">
      <p class="dim">{{ $t('Choose a session or a shorter period to compare it with prior battles.') }}</p>
    </section>
    <button v-if="!monitor && run && drill && exampleCount" class="action mt-2" @click="showExamples">
      {{
        trainable && (drill.goal.key !== run.goal.key || drill.goal.kind !== run.goal.kind)
          ? $t('Explore another drill')
          : $t('Review examples')
      }}
      <Icon name="next" class="size-4" />
    </button>
    <section v-if="!monitor && recent.length > 1" class="mt-5">
      <h3 class="section-title">{{ $t('Damage per tank') }}</h3>
      <p class="note my-1">{{ $t('Full reports / prior average (up to 30)') }}</p>
      <button class="tank" v-for="t in recent" :key="t.key" @click="$emit('select', t.key)">
        <TankThumbnail :image-key="t.key" />
        <TankTier :image-key="t.key" :tier="review.tanks.find(tank => tank.key === t.key)?.tier" />
        <span class="truncate" :title="t.name">{{ t.name }}</span>
        <small class="dim">×{{ t.recent.battles }}</small>
        <b class="ml-auto"
          >{{ number(t.recent.avgDamage) }}
          <span class="dim">/ {{ t.baseline.battles ? number(t.baseline.avgDamage) : '—' }}</span></b
        >
      </button>
    </section>
    <div v-if="!monitor" class="tools mt-1">
      <router-link class="action" to="/coach?weekly=1">{{ $t('Your weekly review') }} <Icon name="next" class="size-4" /></router-link>
      <router-link v-if="!run" class="action" to="/coach?tab=history">{{ $t('Drill history') }}</router-link>
    </div>
    <DrillDialog v-if="pendingGoal" :goal="pendingGoal" :offer-monitor="!monitor" @close="pendingGoal = null" />
    <PanelDialog
      v-if="examples"
      :title="examples.goal.name + ' · ' + examples.goal.title"
      @close="examples = null"
    >
      <p v-if="review.startedAt && review.endedAt" class="note mb-2">
        {{ date.formatRange(review.startedAt, review.endedAt) }} {{ $t('· Full Random Battle reports') }}
      </p>
      <p>{{ $t(examples.reason) }}</p>
      <p class="mt-2">{{ $t(examples.goal.instruction) }}</p>
      <p class="note my-3">{{ $t(examples.insight?.detail) || $t('Examples from this selection.') }}</p>
      <EvidenceList :drill="examples" @open="$emit('open', $event)" />
      <button
        v-if="examples.insight?.canTrain !== false"
        class="btn primary w-full"
        @click="
          pendingGoal = examples.goal;
          examples = null;
        "
      >
        {{ pin ? $t('Change drill') : $t('Pin to monitor') }}
      </button>
    </PanelDialog>
  </aside>
</template>
<style scoped>
.lesson {
  overflow-wrap: anywhere;
  padding: clamp(14px, 1.3vw, 22px) 0 0;
}
.lesson.active {
  padding-top: 10px;
}
h4 {
  margin: 6px 0 10px;
  font-size: clamp(23px, 2vw, 34px);
  text-wrap: balance;
}
.monitor .lesson {
  background: var(--card);
  padding: clamp(14px, 1.65vw, 32px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.monitor .lesson > h3 {
  font-size: max(0.8em, 13px);
}
.monitor .lesson h4 {
  font-size: min(3.2vw, 5.6vh, 56px);
  margin-block: 0.35em;
}
.monitor .lesson > .dim {
  font-size: 0.87em;
}
.monitor .lesson .tools {
  margin-top: 1em;
}
.monitor .lesson .btn {
  font-size: max(15px, 0.85em);
  min-height: max(44px, 2.7em);
}
.monitor .lesson.active {
  padding-top: 0.55em;
}
.monitor :deep(.progress) {
  font-size: max(14px, 0.89em);
}
.tank {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 7px;
  min-height: 44px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}
.tank:hover {
  color: var(--gold);
}
@media (max-height: 650px) {
  aside:not(.monitor) .explanation {
    display: none;
  }
  .lesson {
    padding-top: 7px;
  }
  .lesson .tools {
    margin-top: 6px;
  }
  .lesson h4 {
    font-size: 21px;
    margin: 4px 0;
  }
  .lesson p {
    font-size: 13px;
    line-height: 1.4;
  }
  .monitor .lesson {
    padding: 10px 14px;
  }
  .monitor .lesson .tools {
    margin-top: 6px;
  }
}
</style>
