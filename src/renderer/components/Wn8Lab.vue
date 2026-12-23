<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { Wn8LabData, Wn8Period } from '../../shared/types/wn8-lab';
import { getWn8Color } from '../../shared/utils/wn8';
import {
  canSimulate,
  metrics,
  preparePlan,
  simulate,
  type Assumptions,
  type Horizon,
  type Metric,
} from '../../shared/utils/wn8-lab';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { useConfigStore } from '../stores/config';
import type { Goal } from '../utils/drill';
import { clock, date, number, signed } from '../utils/format';
import Icon from './Icon.vue';

const emit = defineEmits<{ train: [goal: Goal] }>();
const config = useConfigStore();
const initial = useRoute().query;
const period = ref<Wn8Period>(initial.period === '7' ? 7 : initial.period === '30' ? 30 : 'last');
const next = ref<Horizon>(5);
const key = ref(typeof initial.tank === 'string' ? initial.tank : '');
const all = ref(initial.scope === 'all');
const target = ref(2000);
const reload = ref(0);
const data = shallowRef<Wn8LabData>();
const error = ref(false);
const inputs = ref<Assumptions>();
const periods = { last: 'Last session', 7: 'Last 7 days', 30: 'Last 30 days' };
const expectation = new Intl.NumberFormat('en-US', { maximumFractionDigits: 5 });
const labels = {
  damage: 'Avg damage',
  kills: 'Frags',
  spotted: 'Enemies spotted',
  dropped: 'Defence points',
  wins: 'Wins',
};
const denominators = {
  damage: 'expDmg',
  kills: 'expFrag',
  spotted: 'expSpot',
  dropped: 'expDef',
  wins: 'expWinRate',
} as const;
const horizons = [5, 10, 20, 0] as const;
const resetNotice = ref(false);
const edited = computed(() => !!plan.value && !!inputs.value &&
  metrics.some(k => inputs.value![k] !== plan.value!.defaults[k]));
const plan = computed(() => data.value && preparePlan(data.value.tanks, key.value, all.value, next.value));
const result = computed(() => plan.value && inputs.value && simulate(plan.value, inputs.value, target.value));
const minimum = computed(() => result.value?.minimum);
const trainable = computed(
  () => !!minimum.value?.damage && !minimum.value.extreme && !result.value?.extremeCounts.length,
);
const preview = computed(() => result.value && plan.value && inputs.value && plan.value.preview(inputs.value));
const scale = computed(
  () => Math.max(target.value, result.value?.projected ?? 0, plan.value?.current ?? 0) * 1.08,
);
const missing = computed(() => data.value?.tanks.filter((t) => t.totals.battles && !canSimulate(t)));
const owner = computed(() => [config.config?.accountId, config.config?.region].join('/'));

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
      if (!snapshot.tanks.some((t) => t.key === key.value && canSimulate(t))) {
        key.value = snapshot.tanks.find(canSimulate)?.key ?? '';
      }
      data.value = snapshot;
    } catch {
      if (!cancelled) {
        data.value = undefined;
        error.value = true;
      }
    }
  },
  { immediate: true },
);

function reset() {
  resetNotice.value = false;
  inputs.value = plan.value ? { ...plan.value.defaults } : undefined;
}
watch(plan, (now, before) => {
  // Changing the rating scope keeps the experiment. Reset only when the
  // block being edited actually changes (including late report corrections).
  if (
    !now ||
    !before ||
    now.tank.key !== before.tank.key ||
    now.next !== before.next ||
    now.n !== before.n ||
    metrics.some((k) => now.defaults[k] !== before.defaults[k])
  ) {
    const discarded = before && inputs.value && metrics.some(k => inputs.value![k] !== before.defaults[k]);
    const notify = !!discarded || (!before && resetNotice.value);
    reset();
    resetNotice.value = notify;
  }
});

function step(k: Metric) {
  const change = result.value?.changes.find((c) => c.key === k);
  if (inputs.value && change) inputs.value[k] += change.amount;
}

// Keep unrounded totals for the pristine sample. Do not write a rounded
// average back to the model just because a repeating decimal was displayed.
function edit(k: Metric, event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber;
  if (inputs.value) inputs.value[k] = k === 'damage' ? +value.toFixed(2) : value;
}

function count(n: number, label: string) {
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
  emit('train', {
    key: model.tank.key,
    name: model.tank.name,
    kind: 'damage',
    target: goal.damage,
    title: 'Find another angle',
    instruction: 'When your lane goes quiet, look for a second angle with cover before moving.',
    scenario:
      `${periods[period.value]} · ${scope} · ${model.rated} rated · ${number(model.current)} WN8. Reaching ${number(target.value)} WN8 over ${count(model.rated + model.next, 'battle')} ` +
      `assumes ${number(goal.damage)} average damage, ${count(a.kills, 'frag')}, ${count(a.spotted, 'spot')}, ${count(a.dropped, 'defence point')} and ` +
      `${count(a.wins, 'win')} across ${block}. Passing the drill alone does not guarantee that average or rating.`,
  });
}
</script>

<template>
  <section class="lab" aria-label="WN8 lab">
    <div class="spread filters">
      <h3 class="section-title">What would lift your WN8?</h3>
      <div class="tools">
        <select v-model="period" aria-label="Sample period" class="field">
          <option v-for="range of ['last', 7, 30] as const" :key="range" :value="range">
            {{ periods[range] }}
          </option>
        </select>
        <template v-if="plan && data">
          <select v-model="key" aria-label="Tank to change" class="field vehicle">
            <option v-for="t of data.tanks" :key="t.key" :value="t.key" :disabled="!canSimulate(t)">
              {{ t.name }} ·
              {{ !t.totals.battles ? 'No reports' : !canSimulate(t) ? 'No XVM match' : t.totals.battles }}
            </option>
          </select>
          <select v-model="all" aria-label="Rating scope" class="field">
            <option :value="false">This tank only</option>
            <option :value="true">All rated tanks</option>
          </select>
        </template>
      </div>
    </div>

    <div v-if="error" class="spread error-line" role="alert">
      Could not read the local sample. <button class="btn" @click="reload++">Retry</button>
    </div>
    <div v-else-if="!data" class="blank" role="status">Reading local reports…</div>
    <div v-else-if="!plan || !inputs" class="blank">
      <template v-if="data.tanks.some((t) => t.totals.battles)">
        <h3>No matching XVM values</h3>
        <p>
          Try a different period or use the player menu’s “Sync WG data” while online. This calculator requires a
          match.
        </p>
        <button class="btn mt-3" @click="reload++">Check local data again</button>
      </template>
      <template v-else>
        <h3>No full Random Battle reports in this period</h3>
        <p>Try a longer period or open the battle results in the garage and scan again.</p>
      </template>
    </div>

    <template v-else>
      <div class="layout">
        <div class="readout">
          <div class="spread">
            <label class="tools eyebrow"
              >Target WN8
              <input
                v-model.number="target"
                aria-label="Target WN8"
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
                  <p class="metric-label">Current</p>
                  <b>{{ number(plan.current) }}</b>
                </div>
                <Icon name="next" />
                <div>
                  <p class="metric-label">Projected</p>
                  <b class="rating" :style="{ '--rating': getWn8Color(result.projected) }">{{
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
                    '--rating': getWn8Color(result.projected),
                  }"
                />
                <i class="current" :style="{ left: (plan.current / scale) * 100 + '%' }" />
                <i class="target" :style="{ left: (target / scale) * 100 + '%' }" />
              </div>
              <div class="spread note">
                <span>{{ plan.rated }} rated {{ next ? '+ ' + next + ' new' : '· revised' }}</span>
                <b class="text-gold">{{
                  result.projected >= target
                    ? 'Target met in simulation'
                    : number(target - result.projected) + ' to target'
                }}</b>
              </div>
            </div>
            <div class="answer">
              <p v-if="plan.current >= target" class="positive">Your sample already meets this target.</p>
              <template v-if="minimum?.damage">
                <h4 class="display">{{ number(minimum.damage) }} <span>avg damage</span></h4>
                <p class="dim">
                  Minimum in {{ next ? 'the next' : 'the past' }} {{ plan.n }} for {{ number(minimum.rating) }} WN8
                  over {{ count(plan.rated + next, 'rated battle') }}. Other inputs stay fixed.
                </p>
                <p v-if="minimum.extreme" class="warning">
                  Extreme target. More than twice both your average and XVM’s expectation.
                </p>
                <p v-else-if="result.extremeCounts.length" class="warning">
                  Extreme assumptions for
                  {{ result.extremeCounts.map((k) => labels[k].toLowerCase()).join(', ') }}. Lower those counts
                  before training.
                </p>
                <div class="tools">
                  <button class="btn" @click="inputs.damage = minimum.damage">Apply average</button>
                  <button v-if="trainable" class="btn primary" @click="train">
                    <Icon name="pin" /> Train for 5 battles
                  </button>
                </div>
                <p v-if="trainable" class="note">
                  Aim for this mark in 4 of 5 battles. A low fifth result can still pull the average below target.
                </p>
              </template>
              <p v-else-if="minimum">
                Even zero damage meets this target with these assumptions. Try a higher target.
              </p>
              <p v-else class="warning">
                Out of reach at the lab limit of {{ number(plan.limits.damage) }} damage per battle. Try more
                battles or a lower target.
              </p>
            </div>
          </template>
          <p v-else role="alert" class="warning">
            Use a positive whole WN8 target. Keep counts whole and within their displayed limits.
          </p>
        </div>

        <div class="controls">
          <div class="spread">
            <select v-model="next" aria-label="Battles to model" class="field">
              <option v-for="h of horizons" :key="h" :value="h">
                {{ h ? 'Next ' + h : 'Change past' }}
              </option>
            </select>
            <button class="action" @click="reset"><Icon name="scan" /> Reset inputs</button>
          </div>
          <p v-if="edited" class="note">Changing the sample or receiving corrected results can reset your edits.</p>
          <p v-else-if="resetNotice" role="status" class="note">Sample changed. Inputs reset to the new averages.</p>
          <p class="dim">
            <b class="text-fg">{{ plan.tank.name }}</b> ·
            {{
              next
                ? 'Add ' + next + ' battles.'
                : 'Revise ' + plan.n + (plan.n === 1 ? ' past battle.' : ' past battles.')
            }}
            Only damage is per battle. Drills always use 5 new reports.
          </p>
          <div class="row heading metric-label" aria-hidden="true">
            <span>Metric</span><span>Start</span><span>Try</span><span>Increase</span><span>WN8 gain</span>
          </div>
          <div
            v-for="(k, i) of metrics"
            :key="k"
            class="row"
            :class="{ best: result?.biggest && result.changes[i].delta === result.biggest }"
          >
            <label :for="'lab-' + k">{{ labels[k] }}</label>
            <span class="dim"
              ><span class="sr-only">Starting value </span>{{ number(+plan.defaults[k].toFixed(2)) }}</span
            >
            <input
              :id="'lab-' + k"
              :value="Number.isFinite(inputs[k]) ? +inputs[k].toFixed(2) : ''"
              class="field"
              type="number"
              :step="k === 'damage' ? 'any' : 1"
              required
              min="0"
              :max="plan.limits[k]"
              @input="edit(k, $event)"
            />
            <template v-if="result">
              <button
                class="btn"
                :disabled="!result.changes[i].amount"
                :aria-label="'Increase ' + labels[k] + ' by ' + number(result.changes[i].amount)"
                @click="step(k)"
              >
                {{ result.changes[i].amount ? signed(result.changes[i].amount) : 'Max' }}
              </button>
              <div class="gain">
                <i
                  v-if="result.biggest"
                  aria-hidden="true"
                  :style="{ width: (result.changes[i].delta / result.biggest) * 100 + '%' }"
                />
                <b
                  ><span class="sr-only">WN8 gain </span
                  >{{ result.changes[i].amount ? signed(result.changes[i].delta) : '—' }}</b
                >
              </div>
            </template>
            <span v-else class="range note">0 to {{ number(plan.limits[k]) }}</span>
          </div>
          <p v-if="result?.reduced.length" class="warning" role="status">
            Restoring {{ result.reduced.map((k) => labels[k].toLowerCase()).join(', ') }} to the starting values
            {{
              result.cost ? 'would recover ' + number(result.cost) + ' WN8.' : 'would leave rounded WN8 unchanged.'
            }}
          </p>
          <p class="note">
            Each gain tests one increase from your current inputs. Gains interact and may be capped.
            {{ next ? 'Starting counts use this tank’s rates rounded to whole events.' : '' }}
          </p>
        </div>
      </div>
      <div class="sources note">
        <span
          >{{ count(plan.total, 'Random Battle') }} · {{ count(plan.full, 'full report') }} ·
          {{ plan.rated }} rated<span v-if="plan.full < plan.total">
            · Counters and pending results excluded</span
          ></span
        >
        <span v-if="data.updatedAt"
          >XVM downloaded {{ date.format(data.updatedAt) }} · {{ clock.format(data.updatedAt) }}</span
        >
        <span>Classic WN8 excludes assisted damage. WN8 + assist is separate.</span>
        <span v-if="all && missing?.length">No XVM match for {{ missing.map((t) => t.name).join(', ') }}.</span>
      </div>
      <details v-if="preview" class="math">
        <summary>Check the calculation</summary>
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Totals</th>
                <th scope="col">Current · {{ plan.rated }}</th>
                <th scope="col">XVM · {{ plan.rated }}</th>
                <th scope="col">Projected · {{ preview.sums.battles }}</th>
                <th scope="col">XVM · {{ preview.sums.battles }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="k of metrics" :key="k">
                <td>{{ k === 'damage' ? 'Damage' : labels[k] }}</td>
                <td>{{ number(plan.actual.sums[k]) }}</td>
                <td class="dim">{{ expectation.format(plan.actual.expectedTotals[denominators[k]]) }}</td>
                <td>{{ number(preview.sums[k]) }}</td>
                <td class="dim">{{ expectation.format(preview.expectedTotals[denominators[k]]) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="note">
          Each column covers the stated number of rated battles. We add expectations for each tank before dividing
          the totals. Damage limits the effect of frags, spotting and defence. The win bonus tops out at 261 WN8.
          Displayed averages are rounded. The simulation tests whole damage totals and event counts. The target
          uses the smallest whole average that reaches the rounded rating.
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
  background: var(--card);
  border: 1px solid var(--control);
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
input:invalid {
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
