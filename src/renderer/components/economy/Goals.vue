<script setup lang="ts">
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useWgAccount } from '../../stores/wgAccount';
import { useCreditGoals } from '../../stores/creditGoals';
import { clock, date, number, signed } from '../../utils/format';
import { estimatePurchase } from '../../utils/wallet';
import { fieldVehicles } from '../../data/field-vehicles';
import { tr } from '../../i18n';
import { color } from './metrics';
import Icon from '../Icon.vue';
import PanelDialog from '../PanelDialog.vue';
import CreditProgress from './CreditProgress.vue';
import type { CreditGoal, CreditAction } from '../../../shared/types/economy';

const store = useCreditGoals();
const wg = useWgAccount();
const { plan, saving, failed } = storeToRefs(store);
const mode = ref<'add' | 'balance' | 'edit' | 'remove'>();
const selected = ref<number>();
const focus = computed(() => plan.value?.goals.find(g => g.id === selected.value) ?? store.pinned ?? plan.value?.goals[0]);
const editing = ref<CreditGoal>();
const name = ref('');
const target = ref('');
const balance = ref('');
const monitor = ref(true);
const invalid = ref('');
const titles = { add: 'Add goal', edit: 'Edit goal', remove: 'Remove goal', balance: 'Update balance' };
const balanceNote = 'Enter your balance from the garage. Only full Random Battle reports from battles started after you save will change it.';

function open(next: keyof typeof titles, goal?: CreditGoal) {
  invalid.value = '';
  editing.value = goal;
  name.value = goal?.name ?? '';
  target.value = goal ? String(goal.target) : '';
  balance.value = '';
  monitor.value = !plan.value;
  mode.value = next;
}
function credits(value: string) {
  const digits = value.replace(/\s/g, '');
  return /^\d+$/.test(digits) && Number.isSafeInteger(Number(digits)) ? Number(digits) : NaN;
}
const preview = computed(() => {
  const amount = credits(target.value);
  const current = wg.data?.credits ?? plan.value?.balance ?? credits(balance.value);
  if (!Number.isFinite(current) || !(amount > 0)) return null;
  return { name: name.value.trim() || tr('Credit goal'), target: amount, balance: current };
});
const remaining = computed(() => Math.max(0, (focus.value?.target ?? 0) - (plan.value?.balance ?? 0)));
const estimates = computed(() => store.earners.map(t => ({
  ...t, ...estimatePurchase(remaining.value, t),
})));

async function toggleMonitor(id: number) {
  const hide = plan.value?.monitor === id;
  if (await store.apply({ type: 'monitor', id: hide ? null : id })) selected.value = id;
}

async function submit() {
  invalid.value = '';
  const opening = credits(balance.value);
  const amount = credits(target.value);
  let action: CreditAction;
  if (mode.value === 'remove' && editing.value) action = { type: 'remove', id: editing.value.id };
  else if (((!plan.value && !wg.data) || mode.value === 'balance') && !Number.isFinite(opening)) {
    invalid.value = 'Enter your balance as a whole number of credits, including zero.';
    return;
  } else if (mode.value === 'balance') action = { type: 'balance', balance: opening };
  else if (!name.value.trim() || !(amount > 0)) {
    invalid.value = 'Enter a name and a positive whole number of credits.';
    return;
  } else if (mode.value === 'edit' && editing.value) {
    action = { type: 'edit', id: editing.value.id, name: name.value.trim(), target: amount };
  } else {
    action = { type: 'add', name: name.value.trim(), target: amount, monitor: monitor.value,
      ...(!plan.value && { balance: wg.data ? null : opening }) };
  }
  if (await store.apply(action)) {
    if (action.type === 'add') selected.value = store.plan?.goals.at(-1)?.id;
    if (action.type === 'edit') selected.value = action.id;
    if (action.type === 'remove' && !store.plan) {
      balance.value = name.value = target.value = '';
      monitor.value = true;
      selected.value = undefined;
    }
    mode.value = undefined;
  }
}
</script>

<template>
  <div class="goals">
    <div v-if="failed && !mode && plan !== null" class="error-line spread" role="alert">
      {{ $t('Could not update credit goals.') }} <button class="btn" @click="store.refresh">{{ $t('Retry') }}</button>
    </div>
    <div v-if="plan === undefined && !failed" class="blank" role="status">{{ $t('Loading…') }}</div>
    <router-link v-if="!wg.data && !wg.message && !wg.busy" class="action text-gold" to="/settings?section=wg">
      {{ $t('Wargaming account') }} <Icon name="next" />
    </router-link>
    <template v-if="plan">
      <section v-if="!wg.data" class="wallet">
        <p v-if="store.needsBalance">{{ $t('Reconnect WG or enter a local balance to track progress.') }}</p>
        <template v-else>
        <div><h3 class="eyebrow">{{ $t('Tracked balance') }}</h3><strong>{{ number(plan.balance) }}</strong></div>
        <div>
          <span class="metric-label">{{ $t('Starting balance') }}</span><b>{{ number(plan.opening) }}</b>
          <span class="note">{{ date.format(plan.since) }} · {{ clock.format(plan.since) }}</span>
        </div>
        <div>
          <span class="metric-label">{{ $t('Net credits') }}</span>
          <b :class="color(plan.net)">{{ signed(plan.net) }}</b>
          <span class="note">{{ number(plan.battles) }} {{ $noun(plan.battles, 'full report') }}</span>
        </div>
        </template>
        <button class="btn" @click="open('balance')">{{ $t('Update balance') }}</button>
      </section>
      <p v-if="wg.data" class="note">{{ $t('All goals use the latest WG balance. Battle reports are already included when processed by WG.') }}</p>
      <p v-else-if="!store.needsBalance" class="note">{{ $t('All goals share this balance. Update it after purchases, rewards or other changes outside Random Battles.') }}</p>
      <div class="columns">
        <section>
          <div class="spread">
            <h3 class="section-title">{{ $t('Credit goals') }}</h3>
            <button class="btn primary" @click="open('add')">{{ $t('Add goal') }}</button>
          </div>
          <article v-for="goal in plan.goals" :key="goal.id" :class="{ selected: goal.id === focus?.id }">
            <button class="choose" :title="$t('Purchase planner')" :aria-pressed="goal.id === focus?.id" @click="selected = goal.id">
              <strong v-if="store.needsBalance">{{ goal.name }} · {{ number(goal.target) }}</strong>
              <CreditProgress v-else :name="goal.name" :balance="plan.balance" :target="goal.target" />
            </button>
            <div class="spread">
              <button class="action pin" :aria-pressed="plan.monitor === goal.id" :disabled="saving"
                @click="toggleMonitor(goal.id)">
                <Icon name="monitor" /> {{ $t(plan.monitor === goal.id ? 'Hide from Monitor' : 'Show in Monitor') }}
              </button>
              <div>
                <button class="action" @click="open('edit', goal)">{{ $t('Edit') }}</button>
                <button class="action" @click="open('remove', goal)">{{ $t('Remove') }}</button>
              </div>
            </div>
          </article>
        </section>
        <aside v-if="focus && !store.needsBalance" class="panel">
          <h3 class="eyebrow">{{ $t('Purchase planner') }}</h3>
          <h4 class="section-title">{{ focus.name }}</h4>
          <p v-if="!remaining" class="positive">{{ $t('Goal reached') }}</p>
          <template v-else>
            <p class="note">{{ $t('{0} credits left', number(remaining)) }}</p>
            <div v-for="(e, index) in estimates" :key="index" class="estimate">
              <div><b>{{ e.name }}</b><p class="note">{{ $t('{0} net per battle', signed(Math.round(e.net / e.battles))) }}</p></div>
              <div class="time">
                <strong>{{ number(e.count) }} {{ $noun(e.count, 'battle') }}</strong>
                <p v-if="e.minutes != null" class="note">{{ e.minutes < 60 ? $t('About {0} min', number(e.minutes)) :
                    $t('About {0} h {1} min', number(Math.floor(e.minutes / 60)), number(e.minutes % 60)) }}</p>
              </div>
            </div>
            <p v-if="!estimates.length" class="mt-4">{{ $t('No vehicle qualifies for an estimate yet.') }}</p>
            <p v-if="estimates.length" class="note mt-4">{{ $t('Time uses the average battle length from at least 5 timed reports and excludes breaks.') }}</p>
            <p v-if="wg.garage" class="note mt-4">{{ $t('In garage only') }}</p>
            <p class="note mt-4">{{ $t('Based on positive average net credits over at least 5 full Random Battle reports per vehicle in the last 30 days.') }}</p>
          </template>
          <router-link v-if="store.pinned" class="action" to="/monitor">{{ $t('Open Monitor') }} <Icon name="next" /></router-link>
        </aside>
      </div>
    </template>

    <component :is="plan ? PanelDialog : 'section'" v-if="mode || plan === null"
      :title="mode ? $t(titles[mode]) : undefined" :class="{ setup: !plan }" @close="mode = undefined">
      <form class="editor" @input="invalid = ''" @submit.prevent="submit">
        <h3 v-if="!plan" class="section-title">{{ $t('Set your first credit goal') }}</h3>
        <template v-if="mode === 'remove'">
          <p>{{ $t('Remove “{0}”?', editing?.name ?? '') }}</p>
          <p v-if="plan?.goals.length === 1" class="note">{{ $t('Removing the last goal also clears the tracked balance. Your battle history stays intact.') }}</p>
        </template>
        <template v-else>
          <p v-if="!plan && wg.data" class="note">{{ $t('Saving a goal does not save your WG balance.') }}</p>
          <label v-else-if="!plan || mode === 'balance'">
            {{ $t('Current balance') }}
            <input v-model="balance" class="field" inputmode="numeric" name="balance" autocomplete="off" placeholder="0" />
            <span class="note">{{ $t(balanceNote) }}</span>
          </label>
          <p v-if="mode === 'balance'" class="note">{{ $t('This resets the starting balance for every goal. Your battle history stays intact.') }}</p>
          <template v-else>
            <label>{{ $t('Goal name') }}
              <input v-model="name" class="field" maxlength="64" name="goalName" list="goal-vehicles" :placeholder="$t('e.g. Buy the IS-7')" />
            </label>
            <datalist id="goal-vehicles"><option v-for="v in fieldVehicles" :key="v.tankId" :value="v.name" /></datalist>
            <label>{{ $t('Target balance') }}
              <input v-model="target" class="field" inputmode="numeric" name="target" autocomplete="off" placeholder="6 100 000" />
              <span class="note">{{ $t('For a vehicle, enter its current price in credits, including any discount.') }}</span>
            </label>
            <label v-if="mode !== 'edit'" class="check">
              <input v-model="monitor" type="checkbox" />{{ $t('Show in Monitor') }}
            </label>
            <p v-if="monitor && mode === 'add' && store.pinned" class="note">{{ $t('This replaces “{0}” in Monitor.', store.pinned.name) }}</p>
          </template>
        </template>
        <p v-if="invalid || failed" class="negative" role="alert">{{ $t(invalid || 'Could not update credit goals.') }}</p>
        <div class="tools">
          <button type="submit" class="btn" :class="mode === 'remove' ? 'danger' : 'primary'" :disabled="saving">
            {{ $t(mode === 'remove' ? 'Remove goal' : !plan || mode === 'add' ? 'Add goal' : 'Save changes') }}
          </button>
          <button v-if="plan" type="button" class="btn" @click="mode = undefined">{{ $t('Cancel') }}</button>
        </div>
      </form>
      <aside v-if="!plan" class="preview">
        <h3 class="eyebrow"><Icon name="coins" /> {{ $t('Credit goal') }}</h3>
        <CreditProgress v-if="preview" v-bind="preview" />
        <p v-else class="section-title">{{ $t(wg.data ? 'Enter a target to preview your progress.' : 'Enter your balance and target to preview your progress.') }}</p>
        <p class="note">{{ $t('Track one goal in Monitor while you play. You can switch goals at any time.') }}</p>
      </aside>
    </component>
  </div>
</template>

<style scoped>
.columns, .setup { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(300px, 1fr); align-items: start; gap: var(--panel-pad); margin-top: 24px }
.setup { grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: 1040px; margin: 30px auto }
.editor, label, .preview { display: grid; gap: 14px; min-width: 0 }
.setup form { background: var(--card); padding: var(--panel-pad); border-radius: var(--radius); border: 1px solid var(--line) }
.preview { background: var(--gold-bg); padding: var(--panel-pad); border-left: 3px solid var(--gold); gap: 22px }
label { gap: 6px; font-weight: bold }
label span { font-weight: normal }
label.check { display: flex; align-items: center; min-height: 44px; cursor: pointer; gap: 10px }
input[type=checkbox] { width: 18px; height: 18px; accent-color: var(--gold) }
.wallet { display: flex; gap: 14px 28px; justify-content: space-between; align-items: center; flex-wrap: wrap; border-block: 1px solid var(--line); padding-block: 18px; margin-bottom: 12px }
.wallet strong { font: 800 clamp(36px,4vw,60px)/1.2 var(--display) }
.wallet b { display: block; font: 800 26px/1.2 var(--display) }
article { margin-top: 14px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--card); padding: 0 16px 4px }
article.selected { border-color: var(--gold-dim) }
.choose { width: 100%; text-align: left; padding-block: 16px; border-bottom: 1px solid var(--line) }
.choose:hover, .pin[aria-pressed=true] { color: var(--gold) }
.pin { padding-left: 0 }
aside h4 { margin: 12px 0; overflow-wrap: anywhere }
.estimate { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; justify-content: space-between; padding-block: 14px; border-bottom: 1px solid var(--line) }
.time { text-align: right }
.estimate strong { font: 800 23px/1.2 var(--display); color: var(--gold) }
aside a { color: var(--gold); padding-left: 0; margin-top: 12px }
@media (max-width: 800px) {
  .columns, .setup { grid-template-columns: minmax(0, 1fr) }
  .wallet > div:first-child { width: 100% }
}
</style>
