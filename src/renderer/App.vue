<script setup lang="ts">
import { uiEvent } from './diagnostics';
import { onUnmounted, nextTick, onMounted, ref, watch } from 'vue';
import { language } from './i18n';
import { useWgAccount } from './stores/wgAccount';
import { useGoal } from './composables/useGoal';
import { provideTankThumbnails } from './composables/useTankThumbnails';
import { useScanStore } from './stores/scan';
import { useConfigStore } from './stores/config';
import { usePlayerStore } from './stores/player';
import { useThemeStore } from './stores/theme';
import PanelDialog from './components/PanelDialog.vue';
import DiagnosticsPanel from './components/DiagnosticsPanel.vue';
import AppHeader from './components/AppHeader.vue';
import Icon from './components/Icon.vue';
import Setup from './views/Setup.vue';
import { useRoute } from 'vue-router';
import ToastContainer from './components/ToastContainer.vue';
import WhatsNewModal from './components/WhatsNewModal.vue';
import UpdateBanner from './components/UpdateBanner.vue';
import type { WhatsNewInfo } from '../shared/types';

// Initialize theme as early as possible
useThemeStore();
provideTankThumbnails();

const configStore = useConfigStore();
const scanStore = useScanStore();
const wg = useWgAccount();
const wgTimer = setInterval(() => void wg.run('sync'), 300000);
window.addEventListener('focus', wg.expire);
document.addEventListener('visibilitychange', wg.expire);
onUnmounted(() => {
  clearInterval(wgTimer);
  window.removeEventListener('focus', wg.expire);
  document.removeEventListener('visibilitychange', wg.expire);
});
watch(language, () => scanStore.invalidateBattles());
useGoal();
const route = useRoute();
const content = ref<HTMLElement>();
const positions = new Map<string, number>();
watch(
  () => route.fullPath,
  async (to, from) => {
    if (content.value && !from.startsWith('/battle/')) positions.set(from, content.value.scrollTop);
    // Switching filters in the session should not scroll the active controls away.
    if (route.path === '/' && from.split('?')[0] === '/') return;
    await nextTick();
    if (content.value) content.value.scrollTop = positions.get(to) ?? 0;
  },
);
const ready = ref(false);
const diagnosticsOpen = ref(false);
const startupError = ref('');
const playerStore = usePlayerStore();
watch(
  () => playerStore.playerInfo,
  (info) => {
    if (info?.accountId === configStore.config?.accountId) scanStore.invalidateBattles();
  },
);
const needsSetup = ref(false);
const whatsNew = ref<WhatsNewInfo | null>(null);

// Keep capturing changes even when the dashboard is cached or another tab is open.
watch(
  [ready, needsSetup, () => configStore.config?.accountId, () => configStore.config?.replaysDir, () => configStore.config?.region],
  ([loaded, setup, account, dir], _, cleanup) => {
    if (!loaded || setup || !account || !dir) return;
    scanStore.resetStatus();
    void scanStore.scan();
    const timer = setInterval(() => {
      if (configStore.config?.autoRefresh !== false) void scanStore.scan(true);
    }, 30_000);
    const catchUp = () => {
      if (configStore.config?.autoRefresh !== false && Date.now() - scanStore.lastScan >= 30_000)
        void scanStore.scan(true);
    };
    window.addEventListener('focus', catchUp);
    cleanup(() => {
      window.removeEventListener('focus', catchUp);
      clearInterval(timer);
    });
  },
);

async function maybeShowWhatsNew() {
  try {
    const info = await window.api.getWhatsNew();
    if (info.show) whatsNew.value = info;
  } catch {
    // Non-critical — never block startup on release notes
  }
}

onMounted(start);
async function start() {
  startupError.value = '';
  try {
    await configStore.loadConfig();
  } catch (e) {
    void uiEvent('vue-ready', 'error');
    startupError.value = e instanceof Error ? e.message : String(e);
    return;
  }

  const config = configStore.config;
  needsSetup.value = !config?.replaysDir.trim() || !config.accountId;
  ready.value = true;
  await nextTick();
  requestAnimationFrame(() => {
    if (document.querySelector('#app')?.textContent?.trim()) void uiEvent('vue-ready', 'ok');
  });
  if (needsSetup.value) {
    void uiEvent('setup','start');
    return;
  }
  void maybeShowWhatsNew();
  void playerStore.fetchPlayerInfo();
}

async function onSetupComplete() {
  void uiEvent('setup','ok');
  await configStore.loadConfig();
  needsSetup.value = false;
  // First-time users shouldn't see a changelog on day one — just mark current.
  await window.api.markVersionSeen().catch(() => {});
  await playerStore.fetchPlayerInfo();
}

function closeWhatsNew() {
  whatsNew.value = null;
}
</script>

<template>
  <div class="flex flex-col h-screen bg-surface text-fg overflow-hidden">
    <UpdateBanner v-if="ready && !needsSetup" v-show="!whatsNew && route.path !== '/monitor' && route.name !== 'battle'" />

    <ToastContainer />
    <PanelDialog v-if="diagnosticsOpen" :title="$t('Diagnostics')" @close="diagnosticsOpen = false">
      <DiagnosticsPanel />
    </PanelDialog>
    <WhatsNewModal :info="whatsNew" @close="closeWhatsNew" />
    <div class="flex flex-col flex-1 overflow-hidden">
      <div v-if="startupError" class="blank m-auto">
        <h3>{{ $t('Unable to load settings') }}</h3>
        <p class="mb-3">{{ $t(startupError) }}</p>
        <button class="action" @click="diagnosticsOpen = true">{{ $t('Diagnostics') }}</button>
        <button class="btn" @click="start">{{ $t('Try again') }}</button>
      </div>
      <div v-else-if="!ready" class="m-auto text-muted">{{ $t('Loading Hulldown…') }}</div>
      <Setup v-else-if="needsSetup" @complete="onSetupComplete" @diagnostics="diagnosticsOpen = true" />
      <template v-else>
        <AppHeader />
        <div v-if="scanStore.error && !scanStore.errorDismissed && route.name !== 'battle'" role="alert" class="error-line spread !mb-0 !py-0">
          <span class="min-w-0 flex-1 [overflow-wrap:anywhere]" :title="$t(scanStore.error)">{{ $t(scanStore.error) }}</span>
          <router-link class="action" to="/settings">{{ $t('Check folder') }}</router-link>
          <button class="action" :disabled="scanStore.scanning" @click="scanStore.scan()">{{ $t('Retry') }}</button>
          <button class="action w-11" :aria-label="$t('Dismiss notification')" :title="$t('Dismiss notification')" @click="scanStore.dismissError()">
            <Icon name="close" />
          </button>
        </div>
        <main ref="content" class="flex-1 overflow-y-auto" :class="{ '[scrollbar-gutter:stable]': route.name === 'battle' || route.path === '/' }">
          <!-- Cache only the data-heavy list views. TankDetail (per-id data)
               and Settings (fresh form state) remount on each visit. -->
          <router-view v-slot="{ Component }">
            <keep-alive
              :key="String(configStore.config?.accountId) + configStore.config?.region"
              :include="['Dashboard', 'TankList', 'Analytics', 'Economy', 'Coach', 'News', 'Tutorials']"
            >
              <component :is="Component" />
            </keep-alive>
          </router-view>
        </main>
      </template>
    </div>
  </div>
</template>
