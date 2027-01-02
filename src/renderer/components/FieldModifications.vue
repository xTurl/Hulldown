<script setup lang="ts">
import { romanTier } from '../../shared/utils/vehicles';
import { computed, onMounted, ref, shallowRef } from 'vue';
import { fieldIconFallbacks, type FieldIcon, type FieldIcons } from '../../shared/types/tank-setup';
import type { Side } from '../data/field-modifications';
import { guideVersion } from '../data/tank-setups';
import { fieldGuide } from '../utils/fieldModifications';
import { signed } from '../utils/format';
import Icon from './Icon.vue';
import SetupIcon from './SetupIcon.vue';

const props = defineProps<{ tankId: number; tier?: number }>();
const guide = computed(() => fieldGuide(props.tankId, props.tier));
const originals = shallowRef<FieldIcons>({});
onMounted(async () => {
  if (guide.value) originals.value = await window.api.getFieldIcons().catch(() => ({}));
});
const sides: Side[] = ['left', 'right'];
// The parent keys this preview by vehicle. A null choice explicitly skips a pair.
const preview = ref<(Side | null)[]>([]);
const rows = computed(() => guide.value?.rows.map((row, i) => ({
  ...row, selected: preview.value[i] === undefined ? row.pick : preview.value[i],
})) ?? []);
const changed = computed(() => rows.value.some(row => row.selected !== row.pick));
const active = computed(() => rows.value.flatMap(row =>
  row.selected ? [{ level: row.level, effects: row.options[row.selected].effects }] : []));

function imageFor(icon: FieldIcon, selected: boolean) {
  const images = originals.value;
  const disabled = images[`${icon}_disabled`];
  return selected ? images[icon] ?? disabled : disabled ?? images[icon];
}
</script>

<template>
  <div v-if="!guide" class="blank" role="status">
    <h3>{{ $t('No field modification guide for this vehicle') }}</h3>
    <p>{{ $t('Field modifications are available for eligible Tier VI–X vehicles.') }}</p>
  </div>
  <div v-else class="field-guide">
    <div class="spread">
      <h3 class="eyebrow">{{ $t(guide.role) }} · {{ $t('Tier') }} {{ romanTier(guide.tank.tier) }}</h3>
      <span class="note">{{ $t(guide.byRole ? 'Role suggestions' : 'Vehicle guide') }} · WoT PC {{ guideVersion }}</span>
    </div>
    <div class="columns">
      <div>
        <p>{{ $t(guide.reason) }}</p>
        <div class="spread legend">
          <span><Icon name="ok" /> {{ $t('Hulldown recommendation') }}</span>
          <button class="action" :disabled="!changed" @click="preview = []">{{ $t('Restore recommendations') }}</button>
        </div>
        <div class="tree">
          <div v-for="(row, i) of rows" :key="row.level" class="pair" role="group"
            :aria-label="$t('Modification level {0}', row.level)">
            <b class="level">{{ row.level }}</b>
            <button v-for="side of sides" :key="side" :aria-pressed="row.selected === side"
              @click="preview[i] = row.selected === side ? null : side">
              <SetupIcon :name="fieldIconFallbacks[row.options[side].icon]"
                :original="imageFor(row.options[side].icon, row.selected === side)" />
              <span>{{ $t(row.options[side].name) }}</span>
              <span v-if="row.pick === side" class="recommended">
                <Icon name="ok" /><span class="sr-only">{{ $t('Hulldown recommendation') }}</span>
              </span>
            </button>
          </div>
        </div>
        <p class="note hint">{{ $t('Select an option to preview its effects. Select it again to skip the pair. Your vehicle in the game stays unchanged.') }}</p>
      </div>
      <aside class="effects">
        <h4>{{ $t(changed ? 'Your preview' : 'Recommended setup') }}</h4>
        <div aria-live="polite">
          <div v-for="row of active" :key="row.level" class="group">
            <b>{{ row.level }}</b>
            <dl>
              <div v-for="effect of row.effects" :key="effect.stat">
                <dt>{{ $t(effect.name) }}</dt>
                <dd :class="effect.beneficial ? 'good' : 'bad'">{{ signed(effect.value) }}{{ effect.unit }}</dd>
              </div>
            </dl>
          </div>
          <p v-if="!active.length" class="note">{{ $t('All optional pairs skipped.') }}</p>
        </div>
        <h5>{{ $t('Standard bonuses at maximum level') }}</h5>
        <dl>
          <div v-for="effect of guide.standard" :key="effect.stat">
            <dt>{{ $t(effect.name) }}</dt><dd class="good">{{ signed(effect.value) }}{{ effect.unit }}</dd>
          </div>
        </dl>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.field-guide { margin-top: 20px; container-type: inline-size; }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(330px, 38%); gap: 28px; margin-top: 14px; align-items: start; }
.legend { margin: 8px 0; gap: 4px; font-size: 13px; font-weight: bold; color: var(--gold); }
.legend span { display: flex; align-items: center; gap: 7px; }
.legend button { padding: 0; }
.legend button:disabled { color: var(--muted); }
.tree { position: relative; display: grid; gap: 12px; }
.tree::before { content: ''; position: absolute; inset: 20px auto 20px 50%; width: 1px; background: var(--line); }
.pair { display: grid; grid-template-columns: 1fr 54px 1fr; }
.level { grid-area: 1 / 2; place-self: center; z-index: 1; background: var(--surface); padding: 6px 0; font: 800 20px var(--display); }
.pair button { position: relative; display: flex; align-items: center; gap: 12px; padding: 4px 24px 4px 6px; min-height: 76px;
  font-weight: bold; text-align: left; line-height: 1.4; background: var(--card); color: var(--muted); border: 1px solid var(--line); }
.pair button > svg { flex: none; width: 30px; height: 30px; margin-inline: 8px; }
.pair button > img { width: 68px; height: 68px; flex: none; border-radius: 2px; }
.pair button:hover { border-color: var(--gold-dim); background: var(--card-hover); color: var(--fg); }
.pair button[aria-pressed=true] { border-color: var(--gold-dim); background: var(--gold-bg); color: var(--fg); box-shadow: inset 3px 0 var(--gold); }
.pair button[aria-pressed=true] > svg, .recommended { color: var(--gold); }
.recommended { position: absolute; right: 6px; top: 4px; line-height: 1; }
.hint { margin-top: 14px; max-width: 70ch; }
.effects { padding: 14px 18px 18px; border-top: 2px solid var(--gold); background: var(--card); font-size: 13px; }
h4 { font: 800 22px/1.2 var(--display); margin-bottom: 8px; }
.group { display: grid; grid-template-columns: 32px 1fr; border-top: 1px solid var(--line); padding: 7px 0; }
.group b { font: 800 16px/1.3 var(--display); color: var(--muted); }
dl > div { display: flex; justify-content: space-between; gap: 10px; padding: 1px 0; }
dd { font-weight: bold; white-space: nowrap; }
.good { color: var(--good); }
.bad { color: var(--bad); }
h5 { margin: 4px 0; padding-top: 10px; border-top: 1px solid var(--line); font-weight: bold; }
@container (max-width: 980px) {
  .columns { gap: 18px; }
  .pair { grid-template-columns: 1fr 42px 1fr; }
  .pair button { gap: 8px; font-size: 13px; padding-right: 20px; }
  .pair button > img { width: 56px; height: 56px; }
  .effects { padding: 10px 12px; }
}
@container (max-width: 760px) {
  .columns { grid-template-columns: 1fr; }
  .pair button { overflow-wrap: anywhere; flex-direction: column; justify-content: center; padding: 8px; text-align: center; }
}
</style>
