<script setup lang="ts">
import TankSelect from './TankSelect.vue';
import { COACH_PERIODS, coachLabels, coachPeriod } from '../../shared/utils/periods';
import { locale, language, noun, tr } from '../i18n';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { Wn8LabData, Wn8Period } from '../../shared/types/wn8-lab';
import { getWnxColor } from '../../shared/utils/wnx';
import { getWn8Color } from '../../shared/utils/wn8';
import {
  canSimulate,
  metricsFor,
  type Rating,
  preparePlan,
  simulate,
  type Assumptions,
  type Horizon,
  type Metric,
} from '../../shared/utils/wn8-lab';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { useConfigStore } from '../stores/config';
import type { Goal } from '../utils/drill';
import { clock, date, number, signed, parseLabAverage } from '../utils/format';
import { uiEvent } from '../diagnostics';
import Icon from './Icon.vue';

const emit = defineEmits<{ train: [goal: Goal] }>();
const config = useConfigStore();
const route = useRoute();
const initial = route.query;
const mode = ref<Rating>(initial.rating === 'WNX' ? 'WNX' : 'WN8');
const metrics = computed(() => metricsFor(mode.value));
const wnx = computed(() => mode.value === 'WNX');
const source = computed(() => wnx.value ? 'Tomato.gg' : 'XVM');
const updatedAt = computed(() => wnx.value ? data.value?.wnxUpdatedAt : data.value?.updatedAt);
const color = (value: number) => wnx.value ? getWnxColor(value) : getWn8Color(value);
const period = ref<Wn8Period>(coachPeriod(initial.period) ?? 'last');
const next = ref<Horizon>(5);
const key = ref(typeof initial.tank === 'string' ? initial.tank : '');
const all = ref(initial.scope === 'all');
const target = ref(2000);
const reload = ref(0);
const data = shallowRef<Wn8LabData>();
const error = ref(false);
const inputs = ref<Assumptions>();
const drafts = ref<Partial<Record<Metric, string>>>({});
const expectation = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 5 }));
const labels = {
  damage: 'Avg damage',
  assist: 'Avg assist',
  kills: 'Frags',
  spotted: 'Enemies spotted',
  dropped: 'Defence points',
  wins: 'Wins',
};
const denominators = {
  damage: 'expDmg',
  assist: 'expAssist',
  kills: 'expFrag',
  spotted: 'expSpot',
  dropped: 'expDef',
  wins: 'expWinRate',
} as const;
function displayTotal(sample: NonNullable<typeof preview.value>, metric: Metric, expected = false) {
  const sums: Partial<Record<Metric, number>> = sample.sums;
  const norms: Partial<Record<typeof denominators[Metric], number>> = sample.expectedTotals;
  const value = expected ? norms[denominators[metric]] : sums[metric];
  return value == null ? '—' : expected ? expectation.value.format(value) : number(value);
}
const horizons = [5, 10, 20, 0] as const;
const resetNotice = ref(false);
const edited = computed(() => !!plan.value && !!inputs.value &&
  metrics.value.some(k => inputs.value![k] !== plan.value!.defaults[k]));
const plan = computed(() => data.value && preparePlan(data.value.tanks, key.value, all.value, next.value, mode.value));
const result = computed(() => plan.value && inputs.value && simulate(plan.value, inputs.value, target.value));
const minimum = computed(() => result.value?.minimum);
const trainable = computed(
  () => !!minimum.value?.damage && !minimum.value.extreme && !result.value?.extremeCounts.length,
);
const preview = computed(() => result.value && plan.value && inputs.value && plan.value.preview(inputs.value));
const scale = computed(
  () => Math.max(target.value, result.value?.projected ?? 0, plan.value?.current ?? 0) * 1.08,
);
const tankOptions = computed(() => data.value?.tanks.map(t => ({
  key: t.key, name: t.name, disabled: !canSimulate(t, mode.value),
  note: !t.totals.battles ? tr('No reports') : !canSimulate(t, mode.value) ? tr('No match')
    : wnx.value ? (t.wnxTotals ?? t.totals).battles : t.totals.battles,
})) ?? []);
const missing = computed(() => data.value?.tanks.filter((t) => t.totals.battles && !canSimulate(t, mode.value)));
const owner = computed(() => [config.config?.accountId, config.config?.region].join('/'));

// Returning from Monitor or a coach tab keeps the experiment. A link from
// Session explicitly chooses the rating, period and scope again.
watch(() => route.fullPath, (_, previous) => {
  const query = route.query;
  if (route.path !== '/coach' || query.tab !== 'lab' || !query.period || previous.startsWith('/monitor')) return;
  mode.value = query.rating === 'WNX' ? 'WNX' : 'WN8';
  period.value = coachPeriod(query.period) ?? 'last';
  all.value = query.scope === 'all';
  if (typeof query.tank === 'string') key.value = query.tank;
});

useBattlesInvalidation(() => {
  reload.value++;
});
watch(
  [period, owner, reload],
  async ([range, player], previous, cleanup) => {
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    if (previous?.[0] !== range || previous[1] !== player) data.value = undefined;
    if (previous?.[1] && previous[1] !== player) key.value = '';
    error.value = false;
    try {
      const snapshot = await window.api.getWn8Lab(range);
      if (cancelled) return;
      data.value = snapshot;
    } catch {
      if (!cancelled) {
        data.value = undefined;
        error.value = true;
        uiEvent('lab-view', 'error');
      }
    }
  },
  { immediate: true },
);

watch([data, mode, key], ([sample, rating]) => {
  if (!sample) return;
  const eligible = (t: Wn8LabData['tanks'][number]) => canSimulate(t, rating);
  if (!sample.tanks.some(t => t.key === key.value && eligible(t))) {
    key.value = sample.tanks.find(eligible)?.key ?? '';
  }
});

function reset() {
  drafts.value = {};
  resetNotice.value = false;
  inputs.value = plan.value ? { ...plan.value.defaults } : undefined;
}
watch(plan, (now, before) => {
  if (data.value) uiEvent('lab-view', now ? 'ok' : 'empty', {
    count: now?.rated ?? 0, total: now?.total ?? data.value.tanks.length, full: true,
    match: !!now && now.tank.key === key.value,
  });
  // Changing the rating scope keeps the experiment. Reset only when the
  // block being edited actually changes (including late report corrections).
  if (
    !now ||
    !before ||
    now.mode !== before.mode ||
    now.tank.key !== before.tank.key ||
    now.next !== before.next ||
    now.n !== before.n ||
    metrics.value.some((k) => now.defaults[k] !== before.defaults[k])
  ) {
    const discarded = before && inputs.value && metrics.value.some(k => inputs.value![k] !== before.defaults[k]);
    const notify = !!discarded || (!before && resetNotice.value);
    reset();
    resetNotice.value = notify;
  }
});

function step(k: Metric) {
  const change = result.value?.changes.find((c) => c.key === k);
  if (inputs.value && change) apply(k, inputs.value[k] + change.amount);
}
function apply(k: Metric, value: number) {
  delete drafts.value[k];
  if (inputs.value) inputs.value[k] = value;
}
function average(k: Metric) {
  return k === 'damage' || k === 'assist';
}
function inputValue(k: Metric, value: number) {
  if (drafts.value[k] != null) return drafts.value[k];
  if (!Number.isFinite(value)) return '';
  return average(k) ? value.toLocaleString(locale.value, { maximumFractionDigits: 2, useGrouping: false }) : value;
}

// Keep unrounded totals for the pristine sample. Do not write a rounded
// average back to the model just because a repeating decimal was displayed.
function edit(k: Metric, event: Event) {
  const input = event.target as HTMLInputElement;
  if (!inputs.value) return;
  if (average(k)) drafts.value[k] = input.value;
  inputs.value[k] = average(k) ? parseLabAverage(input.value) : input.valueAsNumber;
}

function count(n: number, label: string) {
  if (label === 'Random Battle' || label === 'full report' || label === 'rated battle')
    return number(n) + ' ' + noun(n, label);
  return number(n) + ' ' + label + (n === 1 ? '' : 's');
}

function train() {
  const model = plan.value;
  const a = inputs.value;
  const goal = minimum.value;
  if (!model || !a || !goal || !trainable.value) return;
  const block = model.next
    ? 'the next ' + model.next + ' battles'
    : model.n === 1
      ? 'one past battle'
      : model.n + ' past battles';
  const scope = all.value ? 'all rated tanks' : 'this tank';
  const extra = wnx.value
    ? (language.value === 'pl' ? `średnia asysta ${number(a.assist)}` : `${number(a.assist)} average assistance`)
    : (language.value === 'pl' ? `punkty obrony ${a.dropped}, zwycięstwa ${a.wins}`
      : `${count(a.dropped, 'defence point')} and ${count(a.wins, 'win')}`);
  emit('train', {
    key: model.tank.key,
    name: model.tank.name,
    kind: 'damage',
    target: goal.damage,
    title: 'Find another angle',
    instruction: 'When your lane goes quiet, look for a second angle with cover before moving.',
    scenario: language.value === 'pl'
      ? `${tr(coachLabels[period.value])} · ${tr(scope)} · ${tr('Rated battles · {0}', model.rated)} · ${number(model.current)} ${mode.value}. ` +
        `Cel ${number(target.value)} ${mode.value} po ${model.rated + model.next} ${model.rated + model.next === 1 ? 'bitwie' : 'bitwach'} zakłada średnio ${number(goal.damage)} uszkodzeń. ` +
        `${model.next ? 'Kolejne bitwy' : 'Wcześniejsze bitwy'} (${model.n}) · zniszczenia ${a.kills}, wykrycia ${a.spotted}, ` +
        `${extra}. Zaliczenie treningu nie gwarantuje tej średniej ani oceny.`
      : `${coachLabels[period.value]} · ${scope} · ${model.rated} rated · ${number(model.current)} ${mode.value}. Reaching ${number(target.value)} ${mode.value} over ${count(model.rated + model.next, 'battle')} ` +
      `assumes ${number(goal.damage)} average damage, ${count(a.kills, 'frag')}, ${count(a.spotted, 'spot')}, ${extra} across ${block}. Passing the drill alone does not guarantee that average or rating.`,
  });
}
</script>

<template>
  <section class="lab" :aria-label="$t('WN8 / WNX lab')">
    <div class="spread filters">
      <div class="tabs" :aria-label="$t('Rating')">
        <button v-for="rating of ['WN8', 'WNX'] as const" :key="rating" :aria-pressed="mode === rating"
          @click="mode = rating">{{ rating }}</button>
      </div>
      <div class="tools">
        <select v-model="period" :aria-label="$t('Sample period')" class="field">
          <option v-for="range of COACH_PERIODS" :key="range" :value="range">
            {{ $t(coachLabels[range]) }}
          </option>
        </select>
        <template v-if="plan && data">
          <TankSelect :model-value="key" :tanks="tankOptions" :aria-label="$t('Tank to change')" class="vehicle"
            @update:model-value="key = String($event)" />
          <select v-model="all" :aria-label="$t('Rating scope')" class="field">
            <option :value="false">{{ $t('This tank only') }}</option>
            <option :value="true">{{ $t('All rated tanks') }}</option>
          </select>
        </template>
      </div>
    </div>

    <div v-if="error" class="spread error-line" role="alert">
      {{ $t('Could not read the local sample.') }} <button class="btn" @click="reload++">{{ $t('Retry') }}</button>
    </div>
    <div v-else-if="!data" class="blank" role="status">{{ $t('Reading local reports…') }}</div>
    <div v-else-if="!plan || !inputs" class="blank">
      <template v-if="data.tanks.some((t) => t.totals.battles)">
        <h3>{{ $t('No matching values from {0}', source) }}</h3>
        <p>
          {{ $t('Try a different period or use the player menu’s “Sync WG data” while online. This calculator requires a match.') }}
        </p>
        <button class="btn mt-3" @click="reload++">{{ $t('Check local data again') }}</button>
      </template>
      <template v-else>
        <h3>{{ $t('No full Random Battle reports in this period') }}</h3>
        <p>{{ $t('Try a longer period. For a missing report, try opening that battle’s result in the WoT garage and scan again.') }}</p>
      </template>
    </div>

    <template v-else>
      <p v-if="plan.rated < plan.total" class="note mb-3">
        {{ $t('Rated full reports · {0} of {1} starts. Counters are excluded.', plan.rated, plan.total) }}
      </p>
      <div class="layout">
        <div class="readout">
          <div class="spread">
            <label class="tools eyebrow"
              >{{ $t('Target {0}', mode) }}
              <input
                v-model.number="target"
                :aria-label="$t('Target {0}', mode)"
                class="field"
                type="number"
                required
                step="1"
                min="1"
              />
            </label>
            <div class="tools presets">
              <button
                v-for="goal in [2000, 2500]"
                :key="goal"
                class="action"
                :aria-pressed="target === goal"
                @click="target = goal"
              >
                {{ number(goal) }}
              </button>
            </div>
          </div>
          <template v-if="result">
            <div role="status" aria-atomic="true">
              <div class="scores">
                <div>
                  <p class="metric-label">{{ $t('Current') }}</p>
                  <b>{{ number(plan.current) }}</b>
                </div>
                <Icon name="next" />
                <div>
                  <p class="metric-label">{{ $t('Projected') }}</p>
                  <b class="rating" :style="{ '--rating': color(result.projected) }">{{
                    number(result.projected)
                  }}</b>
                </div>
                <strong :class="result.projected >= plan.current ? 'positive' : 'negative'">{{
                  signed(result.projected - plan.current)
                }}</strong>
              </div>
              <div class="ruler" aria-hidden="true">
                <div
                  :style="{
                    width: (result.projected / scale) * 100 + '%',
                    '--rating': color(result.projected),
                  }"
                />
                <i class="current" :style="{ left: (plan.current / scale) * 100 + '%' }" />
                <i class="target" :style="{ left: (target / scale) * 100 + '%' }" />
              </div>
              <div class="spread note">
                <span>{{ $t('Rated battles · {0}', plan.rated) }} {{ next ? '+ ' + next + $t(' new') : $t('· revised') }}</span>
                <b class="text-gold">{{
                  result.projected >= target
                    ? $t('Target met in simulation')
                    : number(target - result.projected) + $t(' to target')
                }}</b>
              </div>
            </div>
            <div class="answer">
              <p v-if="plan.current >= target" class="positive">{{ $t('Your sample already meets this target.') }}</p>
              <template v-if="minimum?.damage">
                <h4 class="display">{{ number(minimum.damage) }} <span>{{ $t('avg damage') }}</span></h4>
                <p class="dim">
                  {{ $t(next ? 'Minimum in the next {0} for {1} {3} over {2}. Other inputs stay fixed.'
                    : 'Minimum in the past {0} for {1} {3} over {2}. Other inputs stay fixed.',
                    plan.n, number(minimum.rating), count(plan.rated + next, 'rated battle'), mode) }}
                </p>
                <p v-if="minimum.extreme" class="warning">
                  {{ $t('Extreme target. More than twice both your average and the expected value.') }}
                </p>
                <p v-else-if="result.extremeCounts.length" class="warning">
                  {{ $t('Extreme assumptions for') }}
                  {{ result.extremeCounts.map((k) => tr(labels[k]).toLowerCase()).join(', ') }}{{ $t('. Lower those counts before training.') }}
                </p>
                <div class="tools">
                  <button class="btn" @click="apply('damage', minimum.damage)">{{ $t('Apply average') }}</button>
                  <button v-if="trainable" class="btn primary" @click="train">
                    <Icon name="pin" /> {{ $t('Train for 5 battles') }}
                  </button>
                </div>
                <p v-if="trainable" class="note">
                  {{ $t('The simulation uses the average. To pass the drill, reach {0} damage in at least 4 of your next 5 full reports, even if your average is lower.', number(minimum.damage)) }}
                </p>
              </template>
              <p v-else-if="minimum">
                {{ $t('Even zero damage meets this target with these assumptions. Try a higher target.') }}
              </p>
              <p v-else class="warning">
                {{ $t('Out of reach at the lab limit of') }} {{ number(plan.limits.damage) }} {{ $t('damage per battle. Try more battles or a lower target.') }}
              </p>
            </div>
          </template>
          <p v-else role="alert" class="warning">
            {{ $t('Use a positive whole target, whole counts and averages with up to two decimal places. Check the limits.') }}
          </p>
        </div>

        <div class="controls">
          <div class="spread">
            <select v-model="next" :aria-label="$t('Battles to model')" class="field">
              <option v-for="h of horizons" :key="h" :value="h">
                {{ h ? $t('Next {0}', h) : $t('Change past') }}
              </option>
            </select>
            <button class="action" @click="reset"><Icon name="scan" /> {{ $t('Reset inputs') }}</button>
          </div>
          <p v-if="edited" class="note">{{ $t('Changing the sample or receiving corrected results can reset your edits.') }}</p>
          <p v-else-if="resetNotice" role="status" class="note">{{ $t('Sample changed. Inputs reset to the new averages.') }}</p>
          <p v-if="!next" class="note">{{ $t('Simulating past battles · {0}. Your saved results stay unchanged.', plan.n) }}</p>
          <div class="row heading metric-label" aria-hidden="true">
            <span>{{ $t('Metric') }}</span><span>{{ $t('Start') }}</span><span>{{ $t('Simulation') }}</span><span>{{ $t('Add') }}</span><span>{{ $t('{0} gain', mode) }}</span>
          </div>
          <div
            v-for="(k, i) of metrics"
            :key="k"
            class="row"
            :class="{ best: result?.biggest && result.changes[i].delta === result.biggest }"
          >
            <label :for="'lab-' + k">{{ $t(average(k) ? (k === 'damage' ? 'Damage' : 'Assist') : labels[k]) }}
              <span class="note block">{{ average(k) ? $t('Average per battle') : $t('Series total') }}</span>
            </label>
            <span class="dim"
              ><span class="sr-only">{{ $t('Starting value') }} </span>{{ number(+plan.defaults[k].toFixed(2)) }}</span
            >
            <input
              :id="'lab-' + k"
              :value="inputValue(k, inputs[k])"
              class="field"
              :type="average(k) ? 'text' : 'number'"
              :inputmode="average(k) ? 'decimal' : 'numeric'"
              :aria-invalid="!Number.isFinite(inputs[k]) || inputs[k] < 0 || inputs[k] > plan.limits[k] || (!average(k) && !Number.isInteger(inputs[k]))"
              :step="average(k) ? undefined : 1"
              required
              min="0"
              :max="plan.limits[k]"
              @input="edit(k, $event)"
            />
            <template v-if="result">
              <button
                class="btn"
                :disabled="!result.changes[i].amount"
                :aria-label="$t('Increase ') + $t(labels[k]) + $t(' by ') + number(result.changes[i].amount)"
                @click="step(k)"
              >
                {{ result.changes[i].amount ? signed(result.changes[i].amount) : $t('Max') }}
              </button>
              <div class="gain">
                <i
                  v-if="result.biggest"
                  aria-hidden="true"
                  :style="{ width: (result.changes[i].delta / result.biggest) * 100 + '%' }"
                />
                <b
                  ><span class="sr-only">{{ $t('{0} gain', mode) }} </span
                  >{{ result.changes[i].amount ? signed(result.changes[i].delta) : '—' }}</b
                >
              </div>
            </template>
            <span v-else class="range note">{{ $t('0 to') }} {{ number(plan.limits[k]) }}</span>
          </div>
          <p v-if="result?.reduced.length" class="warning" role="status">
            {{ $t('Restoring') }} {{ result.reduced.map((k) => tr(labels[k]).toLowerCase()).join(', ') }} {{ $t('to the starting values') }}
            {{
              result.cost ? $t('would recover ') + number(result.cost) + ' ' + mode + '.' : $t('would leave the rounded rating unchanged.')
            }}
          </p>
        </div>
      </div>
      <div class="sources note">
        <span
          >{{ count(plan.total, 'Random Battle') }} · {{ count(plan.full, 'full report') }} ·
          {{ $t('Rated battles · {0}', plan.rated) }} <span v-if="plan.full < plan.total">
            {{ $t('· Counters and pending results excluded') }}</span
          ></span
        >
        <span v-if="updatedAt"
          >{{ source }} {{ date.format(updatedAt) }} · {{ clock.format(updatedAt) }}</span
        >
        <span v-if="'fallbackBattles' in plan.actual && plan.actual.fallbackBattles">{{ $t('Tomato.gg uses fallback values for some tanks in this sample.') }}</span>
        <span v-if="all && missing?.length">{{ $t('No match in {0} for', source) }} {{ missing.map((t) => t.name).join(', ') }}.</span>
      </div>
      <details class="math">
        <summary>{{ $t('How does it work?') }}</summary>
        <p v-if="plan.n > 1">
          {{ wnx ? $t('Enter average damage and assistance per battle. Frags and spots are totals for the whole series.') : $t('Enter your average damage per battle. For everything else, enter totals for the whole series.') }}
          {{ $t('For example, if you destroy two tanks per battle, enter {0} under “Frags”.', number(2 * plan.n)) }}
        </p>
        <p class="note">
          {{ $t('Each gain tests one increase from your current inputs. Gains interact and may be capped.') }}
          {{ next ? $t('Starting counts use this tank’s rates rounded to whole events.') : '' }}
          {{ wnx ? $t('WNX counts 67% of assistance. Wins and defence do not affect it.') : $t('Classic WN8 excludes assisted damage.') }}
        </p>
        <div v-if="preview" class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">{{ $t('Totals') }}</th>
                <th scope="col">{{ $t('Current ·') }} {{ plan.rated }}</th>
                <th scope="col">{{ source }} · {{ plan.rated }}</th>
                <th scope="col">{{ $t('Projected ·') }} {{ preview.sums.battles }}</th>
                <th scope="col">{{ source }} · {{ preview.sums.battles }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="k of metrics" :key="k">
                <td>{{ k === 'damage' ? $t('Damage') : k === 'assist' ? $t('Assist') : $t(labels[k]) }}</td>
                <td>{{ displayTotal(plan.actual, k) }}</td>
                <td class="dim">{{ displayTotal(plan.actual, k, true) }}</td>
                <td>{{ displayTotal(preview, k) }}</td>
                <td class="dim">{{ displayTotal(preview, k, true) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="note">
          {{ wnx ? $t('We compare total damage plus 67% of assistance with the same combination for each tank. Damage limits the contribution of frags and spots. Only the final rating is rounded.') : $t('Each column covers the stated number of rated battles. We add expectations for each tank before dividing the totals. Damage limits the effect of frags, spotting and defence. The win bonus tops out at 261 WN8. Displayed averages are rounded. The simulation tests whole damage totals and event counts. The target uses the smallest whole average that reaches the rounded rating.') }}
        </p>
      </details>
    </template>
  </section>
</template>

<style scoped>
.lab {
  overflow-wrap: anywhere;
  --pad: clamp(16px, 2vw, 28px);
}
.btn,
.field,
.tabs button,
.action {
  min-height: 44px;
}
.filters {
  margin-bottom: 16px;
}
.vehicle {
  max-width: min(230px, 90vw);
  text-overflow: ellipsis;
}
.layout {
  display: grid;
  grid-template-columns: minmax(365px, 0.76fr) minmax(0, 1.24fr);
  gap: var(--pad);
  align-items: start;
}
.readout {
  background: linear-gradient(160deg, var(--gold-bg), transparent 28%), var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: var(--pad);
  display: grid;
  gap: 20px;
}
input {
  font-size: 15px;
  font-weight: 700;
  padding-inline: 8px;
  text-align: right;
}
input:invalid, input[aria-invalid=true] {
  border-color: var(--bad);
}
.eyebrow input {
  border-color: var(--gold);
  width: 90px;
  letter-spacing: 0;
}
.presets {
  gap: 4px;
}
.presets [aria-pressed='true'] {
  color: var(--gold);
}
.scores {
  display: flex;
  align-items: center;
  gap: clamp(10px, 1.4vw, 20px);
  flex-wrap: wrap;
}
.scores b {
  font: 800 clamp(38px, 3.5vw, 56px)/1.1 var(--display);
}
.scores strong {
  font-size: 19px;
}
.scores strong,
.scores svg {
  margin-top: 16px;
}
.ruler {
  position: relative;
  margin-block: 20px 10px;
  height: 13px;
  background: var(--line);
}
.ruler::after {
  content: '';
  position: absolute;
  inset: -8px 0 auto;
  height: 5px;
  background: repeating-linear-gradient(90deg, var(--control) 0 1px, transparent 1px 2%);
}
.ruler div {
  height: 100%;
  background: color-mix(in srgb, var(--rating) 70%, var(--fg));
  transition: width 0.16s ease;
}
.ruler i {
  position: absolute;
  top: -4px;
  bottom: -4px;
  border-left: 2px solid var(--fg);
}
.ruler .target {
  border-color: var(--gold);
  z-index: 1;
}
.target::before {
  content: '';
  position: absolute;
  top: -8px;
  left: -6px;
  border: 5px solid transparent;
  border-top: 7px solid var(--gold);
}
.answer {
  border-top: 1px solid var(--line);
  padding-top: 14px;
  display: grid;
  gap: 12px;
}
.answer h4 span {
  font-size: 0.79em;
}
.warning {
  color: var(--bad);
}
.controls {
  min-width: 0;
  display: grid;
  gap: 12px;
}
.row {
  display: grid;
  grid-template-columns: 1.35fr 0.85fr 1fr 0.8fr 1.15fr;
  align-items: center;
  gap: 12px;
  text-align: right;
  padding-block: 7px;
  border-bottom: 1px solid var(--line);
  margin-block: -6px;
}
.row > :first-child {
  text-align: left;
}
.row label .note {
  font-size: 12px;
  font-weight: 400;
}
.row input {
  width: 100%;
}
.row .btn {
  padding-inline: 5px;
  justify-self: stretch;
}
.gain {
  display: grid;
  grid-template-columns: 1fr 54px;
  align-items: center;
  gap: 5px;
}
.gain b {
  grid-column: 2;
}
.gain i {
  background: var(--bar);
  height: 7px;
  transition: width 0.14s;
}
.best .gain,
.best label {
  color: var(--gold);
  font-weight: 700;
}
.best i {
  background: var(--gold);
}
.range {
  grid-column: span 2;
}
.sources {
  display: flex;
  gap: 10px var(--pad);
  flex-wrap: wrap;
  border-top: 1px solid var(--line);
  margin-top: 20px;
  padding-top: 14px;
}
.math summary {
  cursor: pointer;
  min-height: 44px;
  line-height: 44px;
  color: var(--gold);
  font-weight: 700;
}
.math .note {
  margin-block: 12px;
}
@media (max-width: 1100px) {
  .layout {
    grid-template-columns: minmax(350px, 0.8fr) minmax(0, 1.2fr);
  }
  .row {
    gap: 8px;
  }
  .heading {
    letter-spacing: 0;
    font-size: 11px;
  }
  .tabs button {
    padding-inline: 9px;
  }
  .eyebrow {
    gap: 6px;
    letter-spacing: 0.06em;
  }
  .eyebrow input {
    width: 78px;
  }
  .presets {
    gap: 0;
  }
  .presets button {
    padding-inline: 6px;
  }
}
@media (max-width: 920px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .readout {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .readout > .spread {
    grid-column: 1 / -1;
  }
  .answer {
    border-top: 0;
    padding-top: 0;
  }
}
@media (max-width: 740px) {
  .readout {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 540px) {
  .row {
    grid-template-columns: 1fr 1.15fr 0.85fr 0.8fr;
    font-size: 13px;
    gap: 5px;
  }
  .row > :nth-child(2) {
    display: none;
  }
  .row input {
    font-size: 13px;
    padding: 4px;
  }
  .gain {
    grid-template-columns: 1fr 40px;
  }
  .gain i {
    display: none;
  }
}
@media (max-height: 760px) {
  .lab {
    --pad: 16px;
  }
  .readout,
  .answer,
  .controls {
    gap: 10px;
  }
  .row {
    padding-block: 4px;
    margin-block: -5px;
  }
  .filters {
    margin-bottom: 10px;
  }
}
</style>
