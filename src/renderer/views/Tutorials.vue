<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { usePlayerStore } from '../stores/player';
import { tutorials, type Tutorial } from '../data/tutorials';
import TutorialCard from '../components/TutorialCard.vue';
const player = usePlayerStore();
const search = ref('');
const expanded = ref('');
const route = useRoute();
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
    flags.lowSurvival = `Survived ${((100 * s.survived_battles) / s.battles).toFixed(1)}% of career battles`;
  if (s.wins / s.battles < 0.5) flags.lowWinRate = `${((100 * s.wins) / s.battles).toFixed(1)}% career win rate`;
  if (wn8 != null && wn8 < 900 && player.playerInfo?.wn8RatedBattles === s.battles) flags.lowDamage = `${wn8} career WN8`;
  if (s.spotted / s.battles < 0.5)
    flags.lowSpots = `${(s.spotted / s.battles).toFixed(2)} enemies spotted per battle`;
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
      [t.title, t.subtitle, t.difficulty, ...t.tags, ...t.sections.map((s) => s.heading + ' ' + s.body)]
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
      <h2>Guides &amp; mechanics</h2>
      <router-link class="btn" to="/coach">Back to Coach</router-link>
    </header>
    <div class="spread mb-4">
      <input
        class="field grow"
        type="search"
        v-model="search"
        aria-label="Search guides"
        placeholder="Search guides, e.g. spotting, ammo or hull-down"
      /><span class="note">{{ list.length }} guides</span>
    </div>
    <div v-if="!list.length" class="blank">
      No matching guides <button class="action" @click="search = ''">Clear search</button>
    </div>
    <section v-for="{ t, reason } in list" :key="t.id" class="mb-2">
      <p v-if="reason" class="note mt-3 mb-1">Suggested · {{ reason }}</p>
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
            alt="Turret peeking over a ridge"
            width="220"
          />
          <div class="flex-1"><b class="eyebrow mb-2">Try next battle</b>{{ actions[t.id] }}</div>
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
