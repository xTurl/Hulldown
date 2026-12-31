<script setup lang="ts">
import WgLink from '../components/WgLink.vue';
import DiagnosticsPanel from '../components/DiagnosticsPanel.vue';
import LanguagePicker from '../components/LanguagePicker.vue';
import { computed, ref, onMounted, watch } from 'vue';
import { onBeforeRouteLeave, useRoute } from 'vue-router';
import { useConfigStore } from '../stores/config';
import { useThemeStore } from '../stores/theme';
import { useScanStore } from '../stores/scan';
import { usePlayerStore } from '../stores/player';
import { useToastStore } from '../stores/toast';
import { useTanksStore } from '../stores/tanks';
import ProjectInfo from '../components/ProjectInfo.vue';
import ReplayPlayers from '../components/ReplayPlayers.vue';
import PanelDialog from '../components/PanelDialog.vue';
import Icon from '../components/Icon.vue';
import type { CacheStats, DetectedPlayer, ReplayFolderInfo } from '../../shared/types';
import { number } from '../utils/format';

const route = useRoute(),
  config = useConfigStore(),
  theme = useThemeStore(),
  scan = useScanStore(),
  player = usePlayerStore(),
  tanks = useTanksStore(),
  toast = useToastStore();
const cfg = computed(() => config.config!);
function original() {
  const { username, accountId, region, replaysDir, autoRefresh } = cfg.value;
  return { username, accountId, region, replaysDir, autoRefresh };
}
const draft = ref(original()),
  removeKey = ref(false);
const folder = ref<ReplayFolderInfo | null>(null);
const choice = ref<DetectedPlayer | null>(null);
const current = computed(() => ({ playerName: cfg.value.username, accountId: cfg.value.accountId, region: cfg.value.region }));
const changedFolder = computed(() => draft.value.replaysDir.trim() !== cfg.value.replaysDir);
const switched = computed(() => !!choice.value && (choice.value.accountId !== cfg.value.accountId || choice.value.region !== cfg.value.region));
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(original()) || removeKey.value ||
  switched.value || (!!choice.value && choice.value.playerName !== cfg.value.username));
function resetFolder() {
  folder.value = null;
  choice.value = null;
  error.value = '';
  status.value = '';
}
watch(() => draft.value.replaysDir, resetFolder);
const version = ref(''),
  cache = ref<CacheStats | null>(null),
  count = ref<number | null>(null);
const sections = ['Preferences', 'Data & privacy', 'About', 'Diagnostics'] as const;
const selected = ref<number>(0);
const busy = ref(false),
  error = ref(''),
  status = ref('');
const leaving = ref(false);
let resolveNavigation: (answer: boolean) => void = () => {};
onBeforeRouteLeave(() => {
  if (busy.value) return false;
  if (!dirty.value) return true;
  resolveNavigation(false);
  leaving.value = true;
  return new Promise<boolean>((resolve) => {
    resolveNavigation = resolve;
  });
});
function leave(answer: boolean) {
  leaving.value = false;
  resolveNavigation(answer);
}
watch(
  () => route.hash === '#diagnostics' ? 'diagnostics' : route.query.section,
  (k) => {
    selected.value = k === 'diagnostics' ? 3 : k === 'about' ? 2 : k === 'data' ? 1 : 0;
  },
  { immediate: true },
);
function discard() {
  draft.value = original();
  removeKey.value = false;
  resetFolder();
}
async function run(fn: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  status.value = '';
  try {
    await fn();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = false;
  }
}
async function totals() {
  const id = cfg.value.accountId;
  const [stats, n] = await Promise.all([window.api.getCacheStats(), window.api.getBattlesCount()]);
  if (cfg.value.accountId === id) {
    cache.value = stats;
    count.value = n;
  }
}
onMounted(() =>
  run(async () => {
    version.value = await window.api.getAppVersion();
    await totals();
  }),
);
watch(
  () => scan.battlesVersion,
  () =>
    totals().catch((e) => {
      error.value = e instanceof Error ? e.message : String(e);
    }),
);
async function browse() {
  const folder = await window.api.selectFolder();
  if (folder) draft.value.replaysDir = folder;
}
async function detect() {
  resetFolder();
  selected.value = 0;
  folder.value = await window.api.inspectReplayFolder(draft.value.replaysDir.trim());
}
async function save() {
  if (!folder.value && changedFolder.value) return detect();
  if (folder.value && !choice.value?.accountId) return;
  const changePlayer = switched.value;
  await config.saveConfig({
    ...draft.value,
    replaysDir: draft.value.replaysDir.trim(),
    username: choice.value?.playerName ?? cfg.value.username,
    accountId: choice.value?.accountId ?? cfg.value.accountId,
    region: choice.value?.region ?? cfg.value.region,
    removeClaudeApiKey: removeKey.value,
  });
  discard();
  if (changePlayer) {
    player.reset();
    tanks.reset();
    scan.invalidateBattles();
    void player.fetchPlayerInfo();
  }
  toast.success('Settings saved');
}
async function rescan() {
  const result = await scan.scan(false, true);
  if (result && !result.errors) status.value = scan.summary(result);
}
async function clearCache() {
  await window.api.clearCache();
  player.reset();
  tanks.reset();
  await totals();
  status.value = 'Downloaded WG statistics cleared. Fresh data will be fetched on the next sync.';
}
</script>
<template>
  <div class="page settings">
    <header class="page-head">
      <h2>{{ $t('Settings') }}</h2>
      <LanguagePicker />
      <span class="note">{{ cfg.username }} · {{ cfg.region }} · v{{ version }}</span>
    </header>
    <div class="columns">
      <nav>
        <button v-for="(label, i) of sections" :key="label" :aria-pressed="i === selected" @click="selected = i">
          {{ $t(label) }} <Icon name="chev" />
        </button>
      </nav>
      <div>
        <div v-if="dirty" class="spread save">
          <b>{{ $t('Unsaved changes') }}</b>
          <div class="tools">
            <button class="action" :disabled="busy" @click="discard">{{ $t('Discard') }}</button>
            <button class="btn primary" :disabled="busy || !draft.replaysDir.trim() || (!!folder && !choice?.accountId)" @click="run(save)">
              {{ changedFolder && !folder ? $t('Check folder') : switched ? $t('Save and switch player') : $t('Save changes') }}
            </button>
          </div>
        </div>
        <p v-if="error" class="error-line" role="alert">{{ $t(error) }}</p>
        <p v-if="status" role="status" class="positive py-2">{{ $t(status) }}</p>
        <fieldset v-show="selected === 0" :disabled="busy">
          <section>
            <h3 class="section-title">{{ $t('Replay folder') }}</h3>
            <p class="text-gold" v-if="scan.unverified">
              {{ scan.unverified }} {{ $t('replay(s) skipped. Their owner could not be verified.') }}
            </p>
            <p class="note">{{ $t('Select the replays folder inside World of Tanks. Your files stay on this device.') }}</p>
            <div class="tools my-4">
              <input class="field grow" v-model="draft.replaysDir" :aria-label="$t('Replay folder')" /><button
                class="btn"
                @click="run(browse)"
              >
                {{ $t('Browse') }}
              </button>
            </div>
            <ReplayPlayers v-if="folder" v-model="choice" :folder="folder" :current="current" />
            <div v-if="!changedFolder || folder" class="spread">
              <div v-if="!folder">
                <b>{{ draft.username || $t('No player detected') }} · {{ draft.region }}</b>
                <p class="note">{{ $t('Account') }} {{ draft.accountId || '—' }}</p>
              </div>
              <button class="btn" :disabled="!draft.replaysDir.trim()" @click="run(detect)">{{ folder ? $t('Check again') : $t('Detect player') }}</button>
            </div>
            <label class="tools mt-4 cursor-pointer"
              ><input type="checkbox" class="w-5 h-5 accent-gold" v-model="draft.autoRefresh" />{{ $t('Scan every 30 seconds while Hulldown is open') }}</label
            >
            <p class="note">{{ $t('Hulldown always scans once at startup and when you change the player or folder.') }}</p>
          </section>
          <section v-if="!switched"><WgLink /></section>
          <section class="spread">
            <div>
              <h3 class="section-title">{{ $t('Appearance') }}</h3>
              <p class="note">{{ $t('Applies immediately on this device.') }}</p>
            </div>
            <div class="tabs">
              <button
                class="capitalize"
                v-for="mode of ['auto', 'dark', 'light'] as const"
                :key="mode"
                :aria-pressed="theme.theme === mode"
                @click="theme.setTheme(mode)"
              >
                {{ mode === 'auto' ? $t('System') : $t(mode) }}
              </button>
            </div>
          </section>
        </fieldset>
        <fieldset v-if="selected === 1" :disabled="busy">
          <section>
            <div class="spread">
              <h3 class="section-title">{{ $t('Battle history ·') }} {{ count === null ? '—' : number(count) }}</h3>
              <button class="btn" :disabled="scan.scanning || dirty" @click="run(rescan)">
                <Icon name="scan" />{{ $t('Rescan all files') }}
              </button>
            </div>
            <p class="text-gold" v-if="scan.unverified">
              {{ scan.unverified }} {{ $t('replay(s) skipped. Their owner could not be verified.') }}
            </p>
            <p class="note">
              {{ $t('Recheck every replay in the saved folder for') }} {{ cfg.username }}{{ $t('. Battles remain in your history even if their replay files have been removed.') }}
            </p>
          </section>
          <section>
            <div class="spread">
              <h3 class="section-title">{{ $t('Wargaming cache') }}</h3>
              <button class="btn" :disabled="dirty" @click="run(clearCache)">{{ $t('Clear WG cache') }}</button>
            </div>
            <p class="note">
              {{ cache?.tanks ?? '—' }} {{ $t('vehicles cached for the active account') }}{{
                cache?.lastSync ? ' · ' + cache.lastSync : ''
              }}{{ $t('. Clearing removes downloaded player and vehicle statistics for') }} {{ cfg.username }} · {{ cfg.region }}{{ $t('. Battle history, progress snapshots, reports and saved advice stay on this device.') }}
            </p>
          </section>
          <section>
            <h3 class="section-title">{{ $t('Local coaching') }}</h3>
            <p class="note">
              {{ $t('Drills, weekly reports and battle reviews use rules on this device. No AI provider is contacted. Your previous reports stay available in Coach.') }}
            </p>
            <label v-if="cfg.hasClaudeApiKey" class="tools mt-3"
              ><input type="checkbox" class="w-5 h-5 accent-gold" v-model="removeKey" />{{ $t('Remove the unused Claude key from the active settings file on save. Any recovery backups are unchanged.') }}</label
            >
          </section>
          <p v-if="dirty" class="note">{{ $t('Save or discard changes before using data tools.') }}</p>
        </fieldset>
        <DiagnosticsPanel v-if="selected === 3" />
        <ProjectInfo v-if="selected === 2" :version="version" />
      </div>
    </div>
    <PanelDialog v-if="leaving" :title="$t('Discard unsaved changes?')" @close="leave(false)">
      <p>{{ $t('You have changes waiting to be saved in Settings.') }}</p>
      <div class="tools mt-5">
        <button class="btn primary" @click="leave(false)">{{ $t('Keep editing') }}</button
        ><button class="btn danger" @click="leave(true)">{{ $t('Discard and leave') }}</button>
      </div>
    </PanelDialog>
  </div>
</template>
<style scoped>
.settings {
  max-width: 1160px;
}
.columns {
  display: grid;
  grid-template-columns: 215px minmax(0, 1fr);
  gap: clamp(18px, 2vw, 32px);
}
nav, .columns > div {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  align-self: start;
  min-width: 0;
}
.columns > div {
  padding: 6px var(--panel-pad);
}
nav {
  padding: 6px;
}
nav button {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  padding: 15px 14px;
  border-radius: 7px;
  font-weight: bold;
  color: var(--muted);
}
nav button:hover,
nav button[aria-pressed='true'] {
  color: var(--gold);
  background: var(--gold-bg);
}
section {
  padding: 18px 0;
}
section + section {
  border-top: 1px solid var(--line);
}
@media (max-width: 820px) {
  .columns { grid-template-columns: minmax(0, 1fr); }
  nav { display: grid; grid-template-columns: repeat(2, 1fr); }
  nav button { padding: 10px; min-height: 44px; }
}
.note {
  margin-top: 7px;
  max-width: 72ch;
  line-height: 1.75;
}
.save {
  position: sticky;
  top: 0;
  background: var(--card);
  border-block: 1px solid var(--control);
  padding: 10px 16px;
  z-index: 2;
}
</style>
