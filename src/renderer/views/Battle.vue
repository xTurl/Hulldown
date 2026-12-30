<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { BattleRecord } from '../../shared/types';
import { useBattleStore } from '../stores/battle';
import { useConfigStore } from '../stores/config';
import { useScanStore } from '../stores/scan';
import { language } from '../i18n';
import BattleReport from '../components/BattleReport.vue';
import Icon from '../components/Icon.vue';

const router = useRouter();
const route = useRoute();
const store = useBattleStore();
const config = useConfigStore();
const scan = useScanStore();
const battle = shallowRef<BattleRecord>();
const loading = ref(false);
const seed = store.selection;
store.selection = undefined;
const owner = config.config!;
const selected = seed?.region === owner.region && seed.battle.accountId === owner.accountId ? seed : undefined;
const rowId = () => route.name === 'battle' ? Number(route.params.id) : NaN;

// A late garage report can change the arena ID. Keep the same row through
// rescans, even when it moves off the original page or out of the Monitor.
watch([rowId, () => scan.battlesVersion], async ([id], previous, cleanup) => {
  if (battle.value?.id !== id) battle.value = undefined;
  loading.value = false;
  if (!Number.isSafeInteger(id) || id < 1) return;
  if (!previous.length && selected?.battle.id === id) {
    battle.value = selected.battle;
    return;
  }
  let stale = false;
  cleanup(() => { stale = true; });
  loading.value = true;
  try {
    const page = await window.api.getSessionReview({ period: 'library', anchorId: id, limit: 1 }, language.value);
    if (stale) return;
    const before = battle.value;
    battle.value = page.rows.find(b => b.id === id && b.accountId === owner.accountId &&
      (!before || (b.playedAt === before.playedAt && b.tankKey === before.tankKey && b.mapName === before.mapName)));
  } catch {
    // A failed refresh needn't discard an already visible report.
  } finally {
    if (!stale) loading.value = false;
  }
}, { immediate: true });

function back() {
  if (window.history.state?.back) router.back();
  else void router.replace('/');
}
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open], :popover-open')) back();
}
onMounted(() => document.addEventListener('keydown', escape));
onUnmounted(() => document.removeEventListener('keydown', escape));
</script>

<template>
  <BattleReport v-if="battle" :key="battle.id" :battle="battle" :initial-view="route.query.view === 'stats' ? 'stats' : 'coach'"
    :saved-attempt="selected?.battle.id === battle.id ? selected.savedAttempt : undefined" @back="back" />
  <div v-else class="page">
    <button class="action" @click="back"><Icon name="next" class="rotate-180" />{{ $t('Back') }}</button>
    <p role="status">{{ $t(loading ? 'Reading the report…' : 'This battle is unavailable.') }}</p>
  </div>
</template>
