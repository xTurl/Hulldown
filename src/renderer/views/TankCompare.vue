<script setup lang="ts">
import NationFlag from '../components/NationFlag.vue';
import { romanTier } from '../../shared/utils/vehicles';
import { computed, onMounted, watch } from 'vue';
import { uiEvent } from '../diagnostics';
import { useRoute, useRouter } from 'vue-router';
import type { Tank } from '../../shared/types';
import TankPicker from '../components/TankPicker.vue';
import TankThumbnail from '../components/TankThumbnail.vue';
import TankMetrics from '../components/TankMetrics.vue';
import { useTanksStore } from '../stores/tanks';
import { TANK_TYPE_LABELS, tankTypeIcon } from '../utils/tankDisplay';
import { formatMetric } from '../utils/tankMetrics';
import { getWn8Color } from '../../shared/utils/wn8';

const store = useTanksStore();
const route = useRoute();
const router = useRouter();
// Keep only the IDs in the route so a sync, reset or back navigation always
// resolves the selection against the active player's current WG results.
const a = computed(() => store.tankList.find(t => t.tankId === Number(route.query.a)) ?? null);
const b = computed(() => store.tankList.find(t => t.tankId === Number(route.query.b) && t !== a.value) ?? null);
watch([a, b], ([left, right]) => {
  const count = Number(!!left) + Number(!!right);
  uiEvent('tank-view', count ? 'ok' : 'empty', { count, total: 2, match: count === 2 });
}, { immediate: true });

function pair(left: Tank | null, right: Tank | null) {
  void router.replace({ query: { a: left?.tankId, b: right?.tankId } });
}

const picked = computed(() => a.value ?? b.value);
const suggestions = computed(() => {
  const first = picked.value;
  const rank = (t: Tank) => first ? Number(first.tier === t.tier) + Number(first.type === t.type) : 0;
  return store.tankList.filter(t => t.tankId !== first?.tankId)
    .sort((x, y) => rank(y) - rank(x) || y.battles - x.battles).slice(0, 6);
});

function select(t: Tank) {
  if (a.value) pair(a.value, t);
  else pair(t, b.value);
}

onMounted(() => {
  if (!store.tankList.length && !store.loading) void store.fetchTankList();
});
</script>

<template>
  <div class="page compare">
    <div class="page-head">
      <h2>{{ $t('Compare WG careers') }}</h2>
      <RouterLink to="/tanks" class="btn">{{ $t('All tanks') }}</RouterLink>
    </div>
    <p class="text-muted">{{ $t('All-time results from Wargaming. Each pair of bars compares one metric.') }}</p>
    <div v-if="store.error" role="alert" class="my-4">
      {{ $error(store.error) }}
      <button class="btn" :disabled="store.loading" @click="store.fetchTankList(true)">{{ $t('Try again') }}</button>
    </div>
    <template v-if="store.tankList.length">
      <section class="pickers" :aria-label="$t('Choose tanks')">
        <TankPicker :model-value="a" label="Tank A" :tanks="store.tankList" :exclude="b?.tankId"
          style="--accent: var(--gold)" @update:model-value="pair($event, b)" />
        <TankPicker :model-value="b" label="Tank B" :tanks="store.tankList" :exclude="a?.tankId"
          style="--accent: var(--steel)" @update:model-value="pair(a, $event)" />
        <button class="btn swap" :disabled="!a || !b" :aria-label="$t('Swap tanks')" :title="$t('Swap tanks')" @click="pair(b, a)">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M3 7h17l-5-5M21 17H4l5 5" />
          </svg>
        </button>
      </section>
      <TankMetrics v-if="a && b" :left="a" :right="b" :left-label="a.name" :right-label="b.name" />
      <section v-else class="suggestions">
        <h3>{{ picked ? $t('Compare with ') + picked.name : $t('Most played') }}</h3>
        <p v-if="picked" class="text-muted mb-3">{{ $t('Tanks of the same class and tier appear first.') }}</p>
        <p v-if="!suggestions.length">{{ $t('Play another tank to compare your results.') }}</p>
        <div class="suggestion-list">
          <button v-for="tank of suggestions" :key="tank.tankId" @click="select(tank)">
            <TankThumbnail :image-key="tank.imageKey" :tank-id="tank.tankId" :type="tank.type" />
            <img v-if="tankTypeIcon(tank.type)" :src="tankTypeIcon(tank.type, tank.isPremium)" alt="" />
            <span>
              <strong>{{ tank.name }}</strong>
              <small><NationFlag :nation="tank.nation" /> {{ romanTier(tank.tier) }} · {{ $t(TANK_TYPE_LABELS[tank.type] ?? tank.type) }}</small>
            </span>
            <span class="sample">
              <strong v-if="tank.hasExpectedValues" class="rating" :style="{ '--rating': getWn8Color(tank.wn8) }">{{ formatMetric('wn8', tank.wn8) }}</strong>
              <template v-else>—</template>
              <small>WN8</small>
            </span>
            <span>{{ formatMetric('battles', tank.battles) }} <small>{{ $noun(tank.battles, 'battle') }}</small></span>
          </button>
        </div>
      </section>
    </template>
    <p v-else-if="!store.error" role="status" class="my-6">{{ store.loading ? $t('Loading your tanks…') : $t('No career results yet.') }}</p>
  </div>
</template>

<style scoped>
.page.compare { max-width: 1080px; --steel: color-mix(in srgb, var(--muted) 65%, #49869f); }
.pickers { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: start; gap: 1rem; margin: 1rem 0 1.25rem; }
.swap { grid-column: 2; grid-row: 1; margin-top: 1.8rem; }
.suggestions { border-top: 1px solid var(--line); padding-top: 1rem; }
h3 { font: 800 1.4rem var(--display); text-transform: uppercase; margin-bottom: .6rem; }
.suggestion-list { display: grid; grid-template-columns: 1fr 1fr; column-gap: 2rem; }
.suggestion-list button { display: flex; align-items: center; gap: .5rem; text-align: left; padding: .8rem .5rem; border-bottom: 1px solid var(--line); }
.suggestion-list button:hover { background: var(--sub); color: var(--gold); }
.suggestion-list img { width: 22px; height: 22px; flex: none; object-fit: contain; }
.suggestion-list .thumbnail { width: 72px; height: 45px; }
.suggestion-list strong { overflow-wrap: anywhere; }
.sample { margin-left: auto; }
.sample, .sample + span { text-align: right; min-width: 3.75rem; }
small { display: block; color: var(--muted); font-size: .82rem; }
@media (max-width: 700px) {
  .pickers { gap: .5rem; }
  .suggestion-list { grid-template-columns: 1fr; }
}
@media (max-width: 420px) { .suggestion-list .thumbnail { display: none; } }
</style>
