<script setup lang="ts">
import { uiEvent } from '../diagnostics';
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useConfigStore } from '../stores/config';
import type { NewsItem } from '../../shared/types';
import { useAsyncData } from '../composables/useAsyncData';
import { formatPubDate, clock } from '../utils/format';
import { useToastStore } from '../stores/toast';
import Icon from './Icon.vue';
const route = useRoute();
const router = useRouter();
const config = useConfigStore();
const toast = useToastStore();
const { data: items, loading, error, lastFetched, load } = useAsyncData<NewsItem[]>(() => window.api.getNews(), []);
const groups = computed(() => ({
  All: items.value,
  Events: items.value.filter(item => item.isEvent),
  'Game updates': items.value.filter(item => item.patchType),
}));
const filter = computed(() => route.query.filter === 'updates' ? 'Game updates' :
  route.query.filter === 'events' ? 'Events' : 'All');
const visible = computed(() => groups.value[filter.value]);
async function open(url: string) {
  try {
    await window.api.openExternal(url);
  } catch {
    toast.error('Could not open this article.');
  }
}
watch([visible, loading, error], () => {
  if (loading.value || route.path !== '/news') return;
  void uiEvent('news-view', error.value ? 'error' : visible.value.length ? 'ok' : 'empty',
    {count: visible.value.length, total: items.value.length});
});
onMounted(load);
</script>
<template>
  <div class="page feed">
    <header class="page-head">
      <h2>{{ $t('World of Tanks news') }}</h2>
      <span class="note">{{ $t('Official feed ·') }} {{ config.config?.region }}</span>
    </header>
    <div class="spread">
      <div class="tabs">
        <button
          v-for="(stories, label) in groups"
          :key="label"
          :aria-pressed="filter === label"
          @click="router.push({ path: '/news', query: { filter: label === 'Events' ? 'events' : label === 'Game updates' ? 'updates' : undefined } })"
        >
          {{ $t(label) }} · {{ stories.length }}
        </button>
      </div>
      <button class="action" :disabled="loading" @click="load">
        <Icon name="scan" />{{ loading ? $t('Checking…') : $t('Refresh') }}
        <span v-if="lastFetched">· {{ clock.format(lastFetched) }}</span>
      </button>
    </div>
    <p v-if="error" class="error-line mt-4" role="alert">
      {{ $t('News unavailable. Check your connection and refresh.') }} {{ items.length ? $t('Showing the previous feed.') : '' }}
    </p>
    <div v-else-if="!visible.length" class="blank mt-4">
      {{ loading ? $t('Reading the feed…') : $t('No matching articles.') }}
    </div>
    <button v-for="item in visible" :key="item.title + item.pubDate" class="story" @click="open(item.link)">
      <div class="note">
        {{ formatPubDate(item.pubDate) }}
        <div class="metric-label mt-1">
          {{ item.patchType || (item.isEvent ? $t('Event') : $t('News')) }} {{ item.version }}
        </div>
      </div>
      <div>
        <h3 class="section-title">{{ item.title }}</h3>
        <p class="dim mt-1">{{ item.description }}</p>
      </div>
      <span class="text-xl dim">↗</span>
    </button>
  </div>
</template>
<style scoped>
.feed {
  max-width: 1120px;
}
.story {
  width: 100%;
  display: grid;
  grid-template-columns: 150px 1fr 24px;
  gap: 22px;
  align-items: start;
  padding: 24px 12px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}
.story:hover {
  background: var(--card);
}
.story:hover h3 {
  color: var(--gold);
}
.story p {
  line-height: 1.65;
  max-width: 78ch;
}
</style>
