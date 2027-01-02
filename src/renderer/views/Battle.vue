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
let adjacent: BattleRecord | undefined;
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
  if (adjacent?.id === id) {
    battle.value = adjacent;
    adjacent = undefined;
    return;
  }
  if (!previous.length && selected?.battle.id === id) {
    battle.value = selected.battle;
    return;
  }
  let stale = false;
  cleanup(() => { stale = true; });
  loading.value = true;
  try {
    const scope = selected?.log ?? { period: 'library' as const };
    let page = await window.api.getSessionReview({ ...scope, anchorId: id, limit: 1 }, language.value);
    if (!stale && selected?.log && page.rows[0]?.id !== id) {
      page = await window.api.getSessionReview({ period: 'library', anchorId: id, limit: 1 }, language.value);
    }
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
const navigating = ref(false);
const navigationError = ref('');
async function move(step: -1 | 1) {
  const row = battle.value;
  if (!row || navigating.value) return;
  navigating.value = true;
  navigationError.value = '';
  try {
    const scope = selected?.log ?? { period: 'library' as const };
    const page = await window.api.getSessionReview({ ...scope, anchorId: row.id, limit: 2 }, language.value);
    const previous = step < 0 && page.offset > 0
      ? await window.api.getSessionReview({ ...scope, offset: page.offset - 1, limit: 2 }, language.value) : null;
    const next = step > 0 ? page.rows[1] : previous?.rows[1]?.id === row.id ? previous.rows[0] : undefined;
    if (rowId() !== row.id || config.config?.accountId !== owner.accountId || config.config.region !== owner.region) return;
    if (page.rows[0]?.id !== row.id || !next) {
      navigationError.value = 'No more battles in this direction.';
      return;
    }
    adjacent = next;
    await router.replace({ name: 'battle', params: { id: next.id }, query: route.query });
  } catch { navigationError.value = 'This battle is unavailable.'; }
  finally { navigating.value = false; }
}
function escape(e: KeyboardEvent) {
  if (e.defaultPrevented || document.querySelector('dialog[open], :popover-open') ||
      (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]'))) return;
  if (!e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && ['j', 'k'].includes(e.key)) {
    e.preventDefault();
    void move(e.key === 'j' ? 1 : -1);
  }
  if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open], :popover-open')) back();
}
onMounted(() => document.addEventListener('keydown', escape));
onUnmounted(() => document.removeEventListener('keydown', escape));
</script>

<template>
  <BattleReport v-if="battle" :key="battle.id" :battle="battle" :initial-view="route.query.view === 'stats' ? 'stats' : 'coach'"
    :saved-attempt="selected?.battle.id === battle.id ? selected.savedAttempt : undefined" @back="back">
    <template #navigation>
      <div class="tools">
        <button class="action" :disabled="navigating" aria-keyshortcuts="k" :title="$t('Previous report (K)')" :aria-label="$t('Previous report (K)')" @click="move(-1)"><Icon name="chev" class="rotate-180" /></button>
        <button class="action" :disabled="navigating" aria-keyshortcuts="j" :title="$t('Next report (J)')" :aria-label="$t('Next report (J)')" @click="move(1)"><Icon name="chev" /></button>
        <span v-if="navigationError" role="status" class="note">{{ $t(navigationError) }}</span>
      </div>
    </template>
  </BattleReport>
  <div v-else class="page">
    <button class="action" @click="back"><Icon name="next" class="rotate-180" />{{ $t('Back') }}</button>
    <p role="status">{{ $t(loading ? 'Reading the report…' : 'This battle is unavailable.') }}</p>
  </div>
</template>
