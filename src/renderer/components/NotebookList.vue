<script setup lang="ts">
import { computed, ref } from 'vue';
import { identifies, useNotebook, type Entry } from '../stores/notebook';
import { useBattleStore } from '../stores/battle';
import { language, mapLabel } from '../i18n';
import { date, clock } from '../utils/format';
import PanelDialog from './PanelDialog.vue';
const book = useNotebook(), store = useBattleStore();
const visible = ref(false), filter = ref('All'), error = ref(false);
const filtered = computed(() => book.entries.filter(e => filter.value === 'All' ||
  (filter.value === 'Favourites' ? e.favorite : e.flags.length)));
async function open(entry: Entry) {
  error.value = false;
  try {
    const { rows: [battle] } = await window.api.getSessionReview({ period: 'library', anchorId: entry.id, limit: 1 }, language.value);
    if (visible.value && book.entries.includes(entry) && battle && identifies(battle, entry)) {
      visible.value = false;
      store.openBattle(battle);
    } else error.value = true;
  } catch { error.value = true; }
}
</script>
<template>
  <button class="action" @click="visible = true">{{ $t('Battle notebook') }} · {{ book.entries.length }}</button>
  <PanelDialog v-if="visible" :title="$t('Battle notebook')" @close="visible = false">
    <div class="tabs">
      <button v-for="k in ['All','Favourites','Questionable advice']" :key="k" :aria-pressed="filter === k" @click="filter = k">{{ $t(k) }}</button>
    </div>
    <p v-if="error" role="alert">{{ $t('This battle is unavailable.') }}</p>
    <p v-if="book.failed" role="alert">{{ $t('Could not read the notebook.') }}</p>
    <p v-else-if="!filtered.length" class="note mt-3">{{ $t('Open Notes in a battle report to add it here.') }}</p>
    <article v-for="item in filtered" :key="item.id" class="py-3 border-b border-line">
      <button class="action" @click="open(item)">{{ item.favorite ? '★' : '' }} {{ item.tankName }} · {{ mapLabel(item.mapName) }} · {{ date.format(item.playedAt) }} {{ clock.format(item.playedAt) }}</button>
      <p class="whitespace-pre-wrap break-words">{{ item.note }}</p>
      <p v-for="(flag, i) in item.flags" :key="i" class="note whitespace-pre-wrap break-words">{{ $t('Questionable advice') }} · {{ flag }}</p>
    </article>
  </PanelDialog>
</template>
