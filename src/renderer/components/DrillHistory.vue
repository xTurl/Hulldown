<script setup lang="ts">
import Icon from './Icon.vue';
import { uiEvent } from '../diagnostics';
import { computed, ref, shallowRef, watch } from 'vue';
import type { DrillRun, Goal } from '../../shared/types/drill';
import { useGoal } from '../composables/useGoal';
import { date, clock } from '../utils/format';
import { completion, raiseTarget } from '../utils/drill';
import EndDrill from './EndDrill.vue';
import DrillProgress from './DrillProgress.vue';

defineEmits<{ train: [goal: Goal]; explore: [] }>();
const { run, error, refresh } = useGoal();
const rows = shallowRef<DrillRun[]>([]);
const offset = ref(0);
const more = ref(false);
const failed = ref(false);
const retry = ref(0);
const loading = ref(false);
const heading = ref<HTMLElement>();
function showCurrent() {
  offset.value = 0;
  // The confirmation dialog still owns focus when the new drill arrives.
  requestAnimationFrame(() => heading.value?.focus());
}
// A repeat can start on any page, but the active drill appears only on the first.
watch(() => run.value?.id, () => {
  if (run.value && !run.value.finished) showCurrent();
});
function entryTime(item: DrillRun) {
  return item.finished ? (item.battles.at(-1)?.playedAt ?? item.finished) : item.since;
}
const entries = computed(() =>
  !offset.value && run.value && !run.value.finished ? [run.value, ...rows.value] : rows.value,
);
watch(
  [offset, () => run.value?.finished, retry],
  async ([start], _, cleanup) => {
    let stale = false;
    cleanup(() => {
      stale = true;
    });
    loading.value = true;
    failed.value = false;
    try {
      const page = await window.api.drillHistory(start);
      if (stale) return;
      rows.value = page.runs;
      more.value = page.more;
      uiEvent('drill-view', entries.value.length ? 'ok' : 'empty', { count: entries.value.length });
    } catch {
      if (!stale) failed.value = true;
    } finally {
      if (!stale) loading.value = false;
    }
  },
  { immediate: true },
);
</script>
<template>
  <section class="log">
    <div class="spread">
      <h3 ref="heading" tabindex="-1" class="section-title">{{ $t('Your five-battle sets') }}</h3>
      <div v-if="more || offset" class="tools">
        <button v-if="offset && run && !run.finished" class="action" :disabled="loading" @click="showCurrent">
          {{ $t('Current drill') }}
        </button>
        <button class="btn" :disabled="!offset || loading" @click="offset -= 5">{{ $t('Newer') }}</button>
        <button class="btn" :disabled="!more || loading" @click="offset += 5">{{ $t('Older') }}</button>
      </div>
    </div>
    <p v-if="entries.length" class="note mt-2">{{ $t('Saved results stay fixed. Select a mark to open the latest report for that battle.') }}</p>
    <p v-if="failed || error" class="error-line">
      {{ $t('Training unavailable.') }}
      <button
        class="action"
        @click="
          retry++;
          refresh();
        "
      >
        {{ $t('Retry') }}
      </button>
    </p>
    <div v-else-if="!entries.length" class="blank">
      <h3>{{ loading ? $t('Reading drills…') : $t('No drills yet') }}</h3>
      <button v-if="!loading" class="btn primary mt-4" @click="$emit('explore')">{{ $t('Choose a drill') }}</button>
    </div>
    <article v-for="item of entries" :key="item.id">
      <div>
        <p class="eyebrow">
          {{ item.finished ? $t('Completed') : $t('In progress') }} · {{ date.format(entryTime(item)) }} ·
          {{ clock.format(entryTime(item)) }}
        </p>
        <h4 class="display my-2">{{ $t(item.goal.title) }}</h4>
        <p class="dim">{{ $t(item.goal.instruction) }}</p>
        <p v-if="item.goal.scenario" class="note mt-2">{{ $t(item.goal.scenario) }}</p>
        <p class="note mt-2" v-if="item.reference">
          {{ $t('Compared with') }} {{ item.reference.count }} {{ $t('reports ·') }}
          {{ date.formatRange(item.reference.first, item.reference.last) }}
        </p>
        <div class="tools mt-4">
          <template v-if="item.finished">
            <button
              v-if="item.goal.target > 0"
              class="btn"
              @click="$emit('train', { ...item.goal, scenario: undefined })"
            >
              {{ item.goal.scenario ? $t('Repeat threshold') : $t('Repeat') }}
            </button>
            <button
              v-if="item.battles.filter((b) => completion(b, item.goal)).length >= 4 && raiseTarget(item.goal)"
              class="btn"
              @click="$emit('train', raiseTarget(item.goal)!)"
            >
              {{ $t('Raise target') }}
            </button>
            <button class="action" @click="$emit('explore')">{{ $t('Change focus') }} <Icon name="next" class="size-4" /></button>
          </template>
          <template v-else>
            <router-link class="btn primary" to="/monitor">{{ $t('Open monitor') }}</router-link>
            <EndDrill :run="item" />
          </template>
        </div>
      </div>
      <DrillProgress :run="item" />
    </article>
  </section>
</template>
<style scoped>
.log {
  max-width: 1080px;
  margin: 14px auto;
}
article {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
  gap: 4vw;
  margin-top: 20px;
  padding: 22px;
  background: var(--card);
  border-top: 2px solid var(--control);
}
article:first-of-type {
  border-color: var(--gold);
}
@media (max-width: 800px) {
  article {
    grid-template-columns: 1fr;
  }
}
</style>
