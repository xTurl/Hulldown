<script setup lang="ts">
import { uiEvent } from '../diagnostics';
import { fixed } from '../utils/format';
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { tr } from '../i18n';
import { usePlayerStore } from '../stores/player';
import { tutorials, type Tutorial } from '../data/tutorials';
import TutorialCard from '../components/TutorialCard.vue';
const player = usePlayerStore();
const search = ref('');
const expanded = ref('');
const route = useRoute();
watch(expanded, id => { if (id) void uiEvent('guide-view', 'ok'); });
const linked = ref('');
watch(() => route.fullPath, () => {
  if (route.path !== '/tutorials') return;
  const guide = tutorials.find(t => t.id === route.query.guide);
  linked.value = guide?.id ?? '';
  if (guide) {
    search.value = '';
    expanded.value = guide.id;
  }
}, { immediate: true });
const reasons = computed(() => {
  const s = player.playerInfo?.statistics;
  const wn8 = player.playerInfo?.wn8;
  const flags: Partial<Record<keyof Tutorial['triggers'], string>> = {};
  if (!s?.battles) return flags;
  if (s.survived_battles / s.battles < 0.35)
    flags.lowSurvival = tr('Survived {0}% of career battles', fixed(100 * s.survived_battles / s.battles, 1));
  if (s.wins / s.battles < 0.5) flags.lowWinRate = tr('{0}% career win rate', fixed(100 * s.wins / s.battles, 1));
  if (wn8 != null && wn8 < 900 && player.playerInfo?.wn8RatedBattles === s.battles) flags.lowDamage = tr('{0} career WN8', wn8);
  if (s.spotted / s.battles < 0.5)
    flags.lowSpots = tr('{0} enemies spotted per battle', fixed(s.spotted / s.battles, 2));
  return flags;
});
const actions: Record<string, string> = {
  'ammo-types': 'Before leaving spawn, choose a shell for the first target you expect to face.',
  overmatch: 'Before you peek, compare the plate you will expose with the gun facing you.',
  spotting: 'Before lighting a crossing, check that an ally has a clear shot into it.',
  'hull-down': 'Find a ridge where you can aim with just your turret exposed, then reverse after firing.',
  sidescraping: 'Try one angled peek with your front plate still behind solid cover.',
  matchmaking: 'Identify one enemy gun to avoid trading with before the countdown ends.',
  'map-awareness': 'After each shot, look at the minimap before choosing whether to peek again.',
  'damage-trading': 'Before trading, check how many enemies can return fire.',
};
const list = computed(() =>
  tutorials
    .filter((t) =>
      [t.title, t.subtitle, t.difficulty, ...t.tags, ...t.sections.flatMap((s) => [s.heading, s.body])]
        .flatMap((text) => [text, tr(text)])
        .join(' ')
        .toLowerCase()
        .includes(search.value.trim().toLowerCase()),
    )
    .map((t) => ({
      t,
      reason: (Object.keys(t.triggers) as (keyof Tutorial['triggers'])[])
        .map((k) => reasons.value[k])
        .find(Boolean),
    }))
    .sort((a, b) => Number(b.t.id === linked.value) - Number(a.t.id === linked.value) || Number(!!b.reason) - Number(!!a.reason)),
);
</script>
<template>
  <div class="page guide">
    <header class="page-head">
      <h2>{{ $t('Guides & mechanics') }}</h2>
      <router-link class="btn" to="/coach">{{ $t('Back to Coach') }}</router-link>
    </header>
    <div class="spread mb-4">
      <input
        class="field grow"
        type="search"
        v-model="search"
        :aria-label="$t('Search guides')"
        :placeholder="$t('Search guides, e.g. spotting, ammo or hull-down')"
      /><span class="note">{{ list.length }} {{ $t('guides') }}</span>
    </div>
    <div v-if="!list.length" class="blank">
      {{ $t('No matching guides') }} <button class="action" @click="search = ''">{{ $t('Clear search') }}</button>
    </div>
    <section v-for="{ t, reason } in list" :key="t.id" class="mb-2">
      <p v-if="reason" class="note mt-3 mb-1">{{ $t('Suggested ·') }} {{ $t(reason) }}</p>
      <TutorialCard
        :tutorial="t"
        :highlighted="!!reason"
        :is-expanded="expanded === t.id"
        :difficulty-color="
          t.difficulty === 'beginner'
            ? 'positive border-line'
            : t.difficulty === 'advanced'
              ? 'text-gold border-line'
              : 'dim border-line'
        "
        @toggle="expanded = expanded === t.id ? '' : t.id"
      >
        <div class="tools mt-4 border-t border-line pt-4">
          <img
            v-if="t.id === 'hull-down'"
            src="../assets/position.svg"
            :alt="$t('Turret peeking over a ridge')"
            width="220"
          />
          <div class="flex-1"><b class="eyebrow mb-2">{{ $t('Try next battle') }}</b>{{ $t(actions[t.id]) }}</div>
        </div>
      </TutorialCard>
    </section>
  </div>
</template>
<style scoped>
.guide {
  max-width: 980px;
}
</style>
