<script setup lang="ts">
import { computed, ref } from 'vue';
import type { BattleRecord, SessionReview, SessionSort } from '../../shared/types';
import { getWn8Color } from '../../shared/utils/wn8';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { tankTypeIcon, masteryLabel } from '../utils/tankDisplay';
import { clock, date, number, assistedRating, duration } from '../utils/format';
import { isReport } from '../utils/drill';
import Icon from './Icon.vue';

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
defineEmits<{
  open: [b: BattleRecord];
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
  ['lifeTime', 'Alive'],
  ['damage', 'Damage'],
  ['assist', 'Assist'],
  ['kills', 'Frags'],
  ['wn8', 'WN8'],
  ['wnx', 'WN8 + A'],
] as const;
const ordinals = computed(() => new Map(props.review.chart.map((b, i) => [b.id, i + 1])));
const dates = computed(
  () => date.format(props.review.startedAt ?? 0) !== date.format(props.review.endedAt ?? 0),
);
const total = computed(() => (props.earlyOnly ? (props.review.earlyDeaths ?? 0) : props.review.count));
const end = computed(() => props.review.offset + props.review.rows.length);
const log = ref<HTMLElement>();
const scroller = ref<HTMLElement>();
function resetScroll() {
  if (scroller.value) scroller.value.scrollTop = 0;
}
function jump() {
  resetScroll();
  log.value?.scrollIntoView({ block: 'start' });
}
defineExpose({ jump, resetScroll, focusLog: () => log.value?.focus() });
</script>
<template>
  <section ref="log" tabindex="-1" aria-label="Battle log">
    <div class="tools controls">
      <h3 class="section-title">Battle log{{ earlyOnly ? '' : ' · ' + number(total) }}</h3>
      <button
        v-if="!library && review.count > 1 && (review.earlyDeaths || earlyOnly)"
        class="action"
        :disabled="loading"
        :aria-pressed="earlyOnly"
        :class="{ chosen: earlyOnly }"
        title="Log only · Full reports with the tank destroyed before 2:00"
        @click="$emit('filter')"
      >
        {{ earlyOnly ? '✓ ' : '' }}Under 2:00 ({{ review.earlyDeaths ?? 0 }}{{ earlyOnly ? ' of ' + number(review.count) : '' }})
      </button>
      <button
        v-if="!library && review.count > 1 && review.chart.some((b) => b.result !== 'incomplete')"
        class="action ml-auto"
        :aria-expanded="!hidden"
        @click="$emit('toggle')"
      >
        <Icon name="session" />{{ hidden ? 'Show' : 'Hide' }} chart
      </button>
      <router-link v-if="!library" class="action" to="/?period=library">All battles →</router-link>
      <router-link v-else class="action" to="/">Last session →</router-link>
    </div>
    <p class="note mb-2" v-if="earlyOnly">
      Only the log is filtered. Full reports with the tank destroyed before 2:00.
    </p>
    <div ref="scroller" class="scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th
              v-for="([key, label], i) of columns"
              :key="key"
              :aria-sort="sort === key ? (ascending ? 'ascending' : 'descending') : 'none'"
              :class="{ left: i < 4 }"
              :title="key === 'wnx' ? assistedRating : ''"
            >
              <button @click="$emit('sort', key)">
                {{ label }}{{ sort === key ? (ascending ? ' ↑' : ' ↓') : '' }}
              </button>
            </th>
            <th aria-label="View battle" />
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="b in review.rows"
            :key="b.id"
            :class="{ related: highlight === b.id, proof: evidence.includes(b.id) }"
            @click="$emit('open', b)"
            @mousemove="($event.movementX || $event.movementY) && $emit('focus', b.id)"
          >
            <td class="dim" :title="date.format(b.playedAt)">
              <small v-if="dates">{{ date.format(b.playedAt) }}</small>
              <span v-if="!library" class="ordinal">{{ ordinals.get(b.id) ?? '·' }}</span
              >{{ clock.format(b.playedAt) }}
            </td>
            <td class="left">
              <button
                class="flex items-center gap-1 h-full"
                @focus="$emit('focus', b.id)"
                :aria-label="
                  'Open ' + b.tankName + ' · ' + normalizeMapName(b.mapName) + ' · ' + clock.format(b.playedAt)
                "
              >
                <img
                  v-if="tankTypeIcon(b.tankType)"
                  :src="tankTypeIcon(b.tankType, b.tankIsPremium)"
                  class="w-5 h-5 object-contain"
                  alt=""
                />
                <b class="truncate" :title="b.tankName">{{ b.tankName }}</b>
                <span v-if="b.markOfMastery" class="text-gold text-xs">{{
                  masteryLabel(b.markOfMastery)
                }}</span>
              </button>
            </td>
            <td class="left dim">
              <span class="block truncate" :title="normalizeMapName(b.mapName)">{{
                normalizeMapName(b.mapName)
              }}</span>
              <small v-if="library">{{
                b.bonusType === 1 ? 'Random' : b.bonusType == null ? 'Unknown mode' : 'Other mode'
              }}</small>
            </td>
            <td class="left">
              <b class="uppercase text-xs" :class="b.result">{{
                b.result === 'incomplete' ? 'Pending' : b.result
              }}</b
              ><small v-if="b.statsEstimated">Counters</small
              ><small v-else-if="b.source === 'report'">Garage</small>
            </td>
            <td>{{ isReport(b) && b.lifeTime <= b.duration ? duration(b.lifeTime) : '—' }}</td>
            <td v-for="key in ['damage', 'assist', 'kills'] as const" :key="key">
              {{ b.result === 'incomplete' ? '—' : number(b[key]) }}
            </td>
            <td
              v-for="(rating, idx) in [b.wn8, b.wnx]"
              :key="idx"
              :class="{ rating: rating != null }"
              :style="{ '--rating': getWn8Color(rating ?? 0) }"
            >
              {{ rating ?? '—' }}
            </td>
            <td><Icon name="chev" class="dim w-3" /></td>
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
        ← Previous
      </button>
      <span class="note">{{ review.offset + 1 }}–{{ end }} of {{ number(total) }}</span>
      <button class="btn" :disabled="loading || end >= total" @click="$emit('page', end)">Next →</button>
    </div>
  </section>
</template>
<style scoped>
.controls {
  gap: 8px;
  min-height: 44px;
}
.controls [aria-pressed='true'] {
  background: var(--gold-bg);
}
.data-table tr.related td:first-child {
  box-shadow: inset 3px 0 var(--gold);
}
.data-table td {
  height: 44px;
}
.scroll {
  max-height: calc(100vh - 135px);
  overflow: auto;
}
.data-table :is(td, th) {
  padding-inline: clamp(5px, 0.6vw, 11px);
}
tr {
  cursor: pointer;
}
tr:hover svg {
  color: var(--gold);
}
small {
  display: block;
  color: var(--muted);
  font-size: 11px;
}
.ordinal {
  display: inline-block;
  font-size: 11px;
  width: 2em;
  color: var(--faint);
}
.proof .ordinal {
  color: var(--gold);
  font-weight: bold;
}
.proof td:first-child {
  box-shadow: inset 2px 0 var(--control);
}
.truncate {
  max-width: clamp(84px, 8.5vw, 160px);
}
@media (max-width: 1220px) {
  .controls {
    gap: 4px;
  }
  .controls .action {
    padding-inline: 6px;
  }
  .data-table :is(td, th) {
    padding-inline: 4px;
  }
  td:last-child svg {
    display: none;
  }
  .data-table td:last-child,
  .data-table th:last-child {
    padding: 0;
  }
}
</style>
