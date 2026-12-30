<script setup lang="ts">
import { computed, reactive, ref, watch, watchPostEffect } from 'vue';
import type { RecordingEvents } from '../../shared/types/battle-map';
import type { RecordedEventKind } from '../../shared/utils/replay-timeline';
import type { RecordingRow } from '../utils/replay-focus';
import { recordingColumns } from '../utils/recording-log';
import { number, replayTime } from '../utils/format';
import { withAmmo } from '../utils/shot-effects';
import BattleIcon from './BattleIcon.vue';
import Icon from './Icon.vue';
import ShellBadge from './ShellBadge.vue';

const props = defineProps<{
  events: RecordingEvents;
  playable: boolean;
  compact?: boolean;
  active?: RecordingRow;
  combat?: { shots: number; hits: number; pens: number };
}>();
defineEmits<{ watch: [kind: RecordedEventKind, index: number]; highlight: [slot?: number] }>();

const selected = reactive({ shot: 'all', loss: 'all' });
watch(() => props.events, () => { selected.shot = selected.loss = 'all'; });

const logs = computed(() => recordingColumns(props.events));
const columns = computed(() => logs.value.map(column => {
  const active = column.options.find(option => option.key === selected[column.kind]) ?? column.options[0];
  return { ...column, active, differences: column.options.filter(option => option.mismatch) };
}));

// Only clear a conflicting filter on an explicit jump from another view.
// Playing the recording through a hidden event keeps both filters intact.
function reveal(row?: RecordingRow) {
  if (!row) return;
  const kind = row.kind === 'shot' ? 'shot' : 'loss';
  const column = columns.value.find(c => c.kind === kind);
  if (!column?.active.rows.some(r => r.kind === row.kind && r.index === row.index)) selected[kind] = 'all';
}
defineExpose({ reveal });

const panel = ref<HTMLElement>();
function resetScroll(event: Event) {
  const list = (event.target as HTMLSelectElement).closest('[data-kind]')?.querySelector('ol');
  if (list) list.scrollTop = 0;
}

watchPostEffect(onCleanup => {
  if (!props.active || !columns.value.length) return;
  const row = panel.value?.querySelector('[aria-current="true"]');
  const list = row?.closest('ol');
  if (!row || !list) return;
  // Reveal the row on selection and after a resize without moving the map.
  const observer = new ResizeObserver(() => {
    const item = row.getBoundingClientRect(), box = list.getBoundingClientRect();
    if (item.top < box.top) list.scrollTop += item.top - box.top;
    else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom;
  });
  observer.observe(list);
  onCleanup(() => observer.disconnect());
});
</script>

<template>
  <section v-if="columns.length || !compact" ref="panel" class="recording-log" :class="compact ? 'compact' : 'my-4'"
    :aria-label="$t('Recorded events')">
    <h4 v-if="!compact" class="eyebrow">{{ $t('Recorded events') }}</h4>
    <template v-if="columns.length">
      <p v-if="!compact" class="note">{{ $t('Times run from the start of battle. The log shows all HP losses and confirmed direct hits for 0 HP.') }}
        <template v-if="playable">{{ $t('Select a time to pause the replay there.') }}</template>
        <template v-else>{{ $t('Recorded events are available without map playback.') }}</template>
      </p>
      <p v-if="combat && !compact" class="totals">
        {{ $t('WoT report') }} · {{ $t('Shots / hits / pens') }}
        <b>{{ number(combat.shots) }} / {{ number(combat.hits) }} / {{ number(combat.pens) }}</b>
      </p>
      <div class="columns">
        <div v-for="column in columns" :key="column.kind" :data-kind="column.kind">
          <h5 :class="{ filtered: column.active.key !== 'all' }">
            <span>{{ column.label }}<small v-if="column.active.key !== 'all'">{{ column.active.label }}</small></span>
            <b>{{ number(column.active.rows.length) }}<template v-if="column.active.key !== 'all'">/{{ number(column.options[0].rows.length) }}</template></b>
            <Icon name="down" />
            <select v-model="selected[column.kind]" :title="$t('Filter {0}', column.label)"
              :aria-label="$t('Filter {0}', column.label)" @change="resetScroll">
              <option v-for="option in column.options" :key="option.key" :value="option.key" :disabled="!option.rows.length">
                {{ option.label }} · {{ number(option.rows.length) }}<template v-if="option.reported != null"> · WoT {{ number(option.reported) }}</template>
              </option>
            </select>
          </h5>
          <div v-if="column.differences.length" class="comparison" :title="$t('WoT counts all hits. The replay lists only events with a known time and outcome.')">
            <span v-for="option in column.differences" :key="option.key">
              {{ option.label }} · {{ $t('Replay {0} · WoT {1}', number(option.rows.length), number(option.reported!)) }}
            </span>
            <span v-if="!compact" class="explanation">{{ $t('WoT counts all hits. The replay lists only events with a known time and outcome.') }}</span>
          </div>
          <ol :aria-label="column.label" :class="{ 'has-ammo': column.active.rows.some(row => row.ammo) }">
            <li v-for="row of column.active.rows" :key="row.kind + row.index">
              <component :is="playable ? 'button' : 'span'" :type="playable ? 'button' : undefined"
                :title="playable ? $t('Show on timeline') : undefined"
                :aria-current="(active?.kind === row.kind && active.index === row.index) || undefined"
                :aria-label="playable ? withAmmo(row.label, row.ammo) : undefined"
                @focus="$emit('highlight', row.slot)" @blur="$emit('highlight')"
                @mouseenter="$emit('highlight', row.slot)" @mouseleave="$emit('highlight')"
                @click="playable && $emit('watch', row.kind, row.index)">
                <time>{{ replayTime(row.time) }}</time>
                <ShellBadge v-if="row.ammo" :ammo="row.ammo" />
                <span v-if="row.kind === 'shot' && row.hp == null" class="outcome">{{ row.tank }}</span>
                <span v-else class="target">
                  <span class="tank">{{ row.tank ?? '—' }}</span>
                  <small v-if="row.effect"><BattleIcon :effects="row.effects" />{{ row.effect }}</small>
                </span>
                <strong v-if="row.hp != null" :class="{ positive: row.hp > 0, negative: row.hp < 0 }">
                  {{ row.hp < 0 ? '−' : '' }}{{ number(Math.abs(row.hp)) }} HP
                </strong>
              </component>
            </li>
          </ol>
        </div>
      </div>
    </template>
    <p v-else class="note">{{ $t('No shot or damage times could be verified.') }}</p>
  </section>
</template>

<style scoped>
.recording-log { container-type: inline-size; border-block: 1px solid var(--line); padding-block: 12px; }
p { margin-top: 8px; }
.columns { margin-top: 12px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; font-size: 13px; font-variant-numeric: tabular-nums; }
.columns > :only-child { grid-column: 1 / -1; }
.totals { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 13px; color: var(--muted); }
.totals b { color: var(--fg); font-variant-numeric: tabular-nums; }
h5 { position: relative; display: flex; gap: 4px; align-items: center; padding: 7px 8px; background: var(--sub); font-weight: bold; }
h5 b { margin-left: auto; }
h5 small { display: block; color: var(--fg); font-size: 12px; }
h5.filtered, h5:hover, h5:focus-within { background: var(--gold-bg); box-shadow: inset 0 0 0 1px var(--gold); }
select option:disabled { color: GrayText; }
select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.comparison { padding: 4px 8px; font-size: 12px; color: var(--muted); background: var(--sub); border-top: 1px solid var(--line); }
.comparison span { display: block; }
[data-kind="shot"] h5 { color: var(--gold); }
[data-kind="loss"] h5 { color: var(--bad); }
ol { max-height: 408px; overflow: auto; scrollbar-width: thin; }
button, li > span {
  width: 100%; display: grid; grid-template-columns: 4.2em minmax(0, 1fr) auto; gap: 1px 6px;
  align-items: center; padding: 5px 8px; min-height: 34px; border-bottom: 1px solid var(--line); text-align: left;
}
time, strong { white-space: nowrap; }
.has-ammo :is(button, li > span) { grid-template-columns: 4.2em 38px minmax(0, 1fr) auto; }
.target { display: contents; }
.target small, .outcome { grid-column: 2 / -1; color: var(--muted); }
.has-ammo :is(.tank, .outcome) { grid-column-start: 3; }
.target small { font-size: 12px; }
strong { grid-column: -2; grid-row: 1; }
button { cursor: pointer; }
button time { color: var(--gold); font-weight: 600; }
strong:not(.positive, .negative) { color: var(--muted); }
button:hover, button:focus-visible { background: var(--gold-bg); outline: 1px solid var(--gold); outline-offset: -1px; }
.compact { border: 0; padding: 0; margin-bottom: 16px; }
.compact .columns { margin-top: 0; gap: 12px; }
.compact ol { max-height: clamp(144px, 24vh, 240px); overscroll-behavior: contain; }
.compact button { min-height: 44px; }
.compact button[aria-current] { background: var(--gold-bg); box-shadow: inset 3px 0 var(--gold); }
@container (max-width: 550px) {
  .columns { gap: 8px; }
  h5 { font-size: 12px; padding-inline: 5px; }
  .columns :is(button, li > span) { grid-template-columns: auto 1fr auto; gap: 2px 5px; font-size: 12px; }
  abbr { justify-self: start; }
  .target { grid-column: 1 / -1; display: flex; align-items: center; flex-wrap: wrap; column-gap: 6px; }
  .outcome { text-align: right; }
}
@container (max-width: 360px) {
  .columns { grid-template-columns: 1fr; }
}
</style>
