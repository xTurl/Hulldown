<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { useGoal } from './composables/useGoal';
import { useScanStore } from './stores/scan';
import { useConfigStore } from './stores/config';
import { usePlayerStore } from './stores/player';
import { useThemeStore } from './stores/theme';
import AppHeader from './components/AppHeader.vue';
import Setup from './views/Setup.vue';
import { useRoute } from 'vue-router';
import ToastContainer from './components/ToastContainer.vue';
import WhatsNewModal from './components/WhatsNewModal.vue';
import type { UpdateInfo, WhatsNewInfo } from '../shared/types';

// Initialize theme as early as possible
useThemeStore();

const configStore = useConfigStore();
const scanStore = useScanStore();
useGoal();
const route = useRoute();
const content = ref<HTMLElement>();
const positions = new Map<string, number>();
watch(
  () => route.fullPath,
  async (to, from) => {
    if (content.value) positions.set(from, content.value.scrollTop);
    await nextTick();
    if (content.value) content.value.scrollTop = positions.get(to) ?? 0;
  },
);
const ready = ref(false);
const startupError = ref('');
const playerStore = usePlayerStore();
watch(
  () => playerStore.playerInfo,
  (info) => {
    if (info?.accountId === configStore.config?.accountId) scanStore.invalidateBattles();
  },
);
const needsSetup = ref(false);
const updateInfo = ref<UpdateInfo | null>(null);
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
    startupError.value = String(e);
    return;
  }

  const config = configStore.config;
  needsSetup.value = !config?.replaysDir.trim() || !config.accountId;
  ready.value = true;
  if (needsSetup.value) return;
  void maybeShowWhatsNew();
  void playerStore.fetchPlayerInfo();

  window.api
    .checkForUpdates()
    .then((info) => {
      updateInfo.value = info;
    })
    .catch(() => {});
}

async function onSetupComplete() {
  await configStore.loadConfig();
  needsSetup.value = false;
  // First-time users shouldn't see a changelog on day one — just mark current.
  await window.api.markVersionSeen().catch(() => {});
  await playerStore.fetchPlayerInfo();
}

function closeWhatsNew() {
  whatsNew.value = null;
}

async function openUpdate() {
  const url = updateInfo.value?.downloadUrl ?? updateInfo.value?.releaseUrl;
  if (url) await window.api.openExternal(url);
}
</script>

<template>
  <div class="flex flex-col h-screen bg-surface text-fg overflow-hidden">
    <!-- Update banner -->
    <div
      v-if="updateInfo && !whatsNew && route.path !== '/monitor'"
      class="flex items-center justify-between gap-4 px-4 py-2 bg-gold-bg border-b border-gold/30 text-sm shrink-0"
    >
      <span class="text-gold font-medium">
        Hulldown {{ updateInfo.version }} is available.
        <span class="text-muted font-normal"
          >{{ updateInfo.downloadUrl ? 'Download the build for this system.' : 'See available builds on the release page.' }}</span
        >
      </span>
      <div class="flex items-center gap-2">
        <button
          @click="openUpdate"
          class="px-3 py-1 bg-gold text-surface text-xs font-semibold rounded-lg hover:opacity-80 transition-opacity"
        >
          {{ updateInfo.downloadUrl ? 'Download' : 'View release' }}
        </button>
        <button aria-label="Dismiss update" @click="updateInfo = null" class="text-muted hover:text-fg transition-colors px-1">✕</button>
      </div>
    </div>

    <ToastContainer />
    <WhatsNewModal :info="whatsNew" @close="closeWhatsNew" />
    <div class="flex flex-col flex-1 overflow-hidden">
      <div v-if="startupError" class="blank m-auto">
        <h3>Unable to load settings</h3>
        <p class="mb-3">{{ startupError }}</p>
        <button class="btn" @click="start">Try again</button>
      </div>
      <div v-else-if="!ready" class="m-auto text-muted">Loading Hulldown…</div>
      <Setup v-else-if="needsSetup" @complete="onSetupComplete" />
      <template v-else>
        <AppHeader />
        <div v-if="scanStore.error" role="alert" class="error-line spread !mb-0 !py-0">
          <span class="min-w-0 flex-1 [overflow-wrap:anywhere]" :title="scanStore.error">{{ scanStore.error }}</span>
          <router-link class="action" to="/settings">Check folder</router-link>
          <button class="action" :disabled="scanStore.scanning" @click="scanStore.scan()">Retry</button>
        </div>
        <main ref="content" class="flex-1 overflow-y-auto">
          <!-- Cache only the data-heavy list views. TankDetail (per-id data)
               and Settings (fresh form state) remount on each visit. -->
          <router-view v-slot="{ Component }">
            <keep-alive
              :key="String(configStore.config?.accountId) + configStore.config?.region"
              :include="['Dashboard', 'TankList', 'Analytics', 'Coach', 'News', 'Tutorials']"
            >
              <component :is="Component" />
            </keep-alive>
          </router-view>
        </main>
      </template>
    </div>
  </div>
</template>
