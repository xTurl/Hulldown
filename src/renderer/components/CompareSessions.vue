<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SessionSummary } from '../../shared/types';
import { clock, date, fixed, number, signed, ratingHint } from '../utils/format';
const props = defineProps<{ sessions: SessionSummary[]; limit: number }>();
const older = ref<SessionSummary[]>([]);
const sessions = computed(() => [...props.sessions, ...older.value]);
const more = ref(false), loading = ref(false), failed = ref(false);
let request = 0;
async function loadOlder() {
  const id = ++request;
  loading.value = true;
  failed.value = false;
  try {
    const page = await window.api.getSessions(100, sessions.value.at(-1)?.startedAt);
    if (id !== request) return;
    older.value.push(...page);
    more.value = page.length === 100;
  } catch { if (id === request) failed.value = true; }
  finally { if (id === request) loading.value = false; }
}
const picks = ref<number[]>([]);
watch(() => props.sessions, rows => {
  ++request;
  loading.value = failed.value = false;
  older.value = [];
  more.value = rows.length >= props.limit;
  const valid = picks.value.filter(id => rows.some(s => s.startedAt === id));
  picks.value = valid.length === 2 ? valid : rows.slice(0, 2).map(s => s.startedAt);
}, { immediate: true });
const pair = computed(() => picks.value.map(id => sessions.value.find(s => s.startedAt === id)!));
const label = (s: SessionSummary) => date.format(s.startedAt) + ' · ' + clock.format(s.startedAt);
const metrics = [
  ['Avg damage', (s: SessionSummary) => s.avgDamage],
  ['Avg assist', (s: SessionSummary) => Math.round(s.totalAssist / s.battles)],
  ['Win rate', (s: SessionSummary) => s.winRate],
  ['WN8', (s: SessionSummary) => s.wn8],
  ['WNX', (s: SessionSummary) => s.wnx],
  ['Net credits', (s: SessionSummary) => s.reports ? s.netCredits : null],
] as const;
const rows = computed(() => metrics.map(([name, get]) => {
  const values = pair.value.map(s => s.battles ? get(s) : null);
  const [a, b] = values;
  const cells = values.map((n, i) => {
    const s = pair.value[i];
    if (n == null) return '—';
    if (name === 'WN8') return number(n) + ' (' + s.rated + ')';
    if (name === 'WNX') return number(n) + (s.wnxFallback ? '*' : '') + ' (' + s.wnxRated + ')';
    return name === 'Win rate' ? fixed(n, 1) + '%' : number(n);
  });
  const hints = pair.value.map(s => name === 'WN8' ? ratingHint('WN8', s.wn8Estimated)
    : name === 'WNX' ? ratingHint('WNX', s.wnxEstimated, s.wnxFallback) : undefined);
  return { name, cells, hints, delta: a == null || b == null ? '—' : name === 'Win rate'
    ? signed(Math.round((a - b) * 10) / 10) + ' pp' : signed(a - b) };
}));
</script>
<template>
  <details v-if="sessions.length > 1" class="my-4">
    <summary class="action">{{ $t('Compare two sessions') }}</summary>
    <div class="tools my-3">
      <label v-for="(_, i) of picks" :key="i">{{ i ? 'B' : 'A' }}
        <select class="field" v-model="picks[i]">
          <option v-for="s of sessions" :key="s.startedAt" :value="s.startedAt" :disabled="s.startedAt === picks[1-i]">{{ label(s) }}</option>
        </select>
      </label>
      <button class="btn" @click="picks = [...picks].reverse()">{{ $t('Swap') }}</button>
    </div>
    <button v-if="more" class="action" :disabled="loading" @click="loadOlder">{{ $t('Load older sessions') }}</button>
    <p v-if="failed" role="alert">{{ $t('Could not load trends.') }}</p>
    <div class="overflow-x-auto">
      <table class="data-table">
        <thead><tr><th>{{ $t('Metric') }}</th><th>A</th><th>B</th><th>A − B</th></tr></thead>
        <tbody>
          <tr><td>{{ $t('Full reports / results / starts') }}</td><td v-for="s in pair" :key="s.startedAt">{{ s.reports }} / {{ s.battles }} / {{ s.total }}</td><td /></tr>
          <tr v-for="row in rows" :key="row.name"><td>{{ $t(row.name) }}</td>
            <td v-for="(value,i) in row.cells" :key="i" :title="row.hints[i]">{{ value }}</td><td>{{ row.delta }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="note mt-2">{{ $t('Ratings show the number of rated battles in brackets. Credits use full reports. Different tanks and coverage can affect comparisons.') }}</p>
  </details>
</template>
