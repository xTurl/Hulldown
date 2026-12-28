<script setup lang="ts">
import LanguagePicker from '../components/LanguagePicker.vue';
import Icon from '../components/Icon.vue';
import { onMounted, ref, watch } from 'vue';
import { useConfigStore } from '../stores/config';
import ReplayPlayers from '../components/ReplayPlayers.vue';
import type { DetectedPlayer, ReplayFolderInfo } from '../../shared/types';

const emit = defineEmits<{ complete: []; diagnostics: [] }>();
const config = useConfigStore();
const recover = config.config?.recoveryRequired === true;
const replaysDir = ref(config.config?.replaysDir ?? '');
const folder = ref<ReplayFolderInfo | null>(null);
const player = ref<DetectedPlayer | null>(null);
const detecting = ref(false);
const saving = ref(false);
const detectError = ref<string | null>(null);

watch(replaysDir, () => { detectError.value = null; });
onMounted(async () => {
  if (replaysDir.value) return;
  const found = await window.api.detectReplayDirectory().catch(() => null);
  if (found && !replaysDir.value) replaysDir.value = found;
});

const openPrivacy = () => window.api.openExternal('https://hulldown.app/privacy/');

async function browseFolder() {
  try {
    const dir = await window.api.selectFolder();
    if (dir) replaysDir.value = dir;
  } catch (e) {
    detectError.value = e instanceof Error ? e.message : String(e);
  }
}

async function detect() {
  if (!replaysDir.value.trim()) return;
  detecting.value = true;
  detectError.value = null;
  try {
    player.value = null;
    folder.value = await window.api.inspectReplayFolder(replaysDir.value.trim());
  } catch (e) {
    detectError.value = e instanceof Error ? e.message : 'Detection failed';
  } finally {
    detecting.value = false;
  }
}

async function finish() {
  if (saving.value || !player.value?.accountId || !config.config) return;
  saving.value = true;
  try {
    await window.api.saveConfig({
      autoRefresh: config.config.autoRefresh,
      recoverConfig: recover,
      replaysDir: replaysDir.value.trim(),
      username: player.value.playerName,
      accountId: player.value.accountId,
      region: player.value.region,
    });
    emit('complete');
  } catch (e) {
    detectError.value = e instanceof Error ? e.message : 'Could not save your settings.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <main class="start">
    <article>
      <div class="brand">
        <h1 class="tools display"><img src="../assets/logo-icon.svg" alt="" width="58" /> HULLDOWN</h1>
        <img class="ridge" src="../assets/ridge.svg" alt="" />
        <p>{{ $t('Review your last session. Choose one thing to practise in your next five battles.') }}</p>
      </div>
      <form @submit.prevent="!folder ? detect() : finish()">
        <div class="spread">
          <span class="eyebrow">{{ $t('Setup ·') }} {{ !folder ? 1 : 2 }} {{ $t('of 2') }}</span>
          <LanguagePicker />
        </div>
        <h2 class="display mt-4 mb-3">{{ !folder ? $t('Find your replays') : folder.players.length === 1 ? $t('Confirm your player') : folder.players.length ? $t('Choose your player') : $t('Check your folder') }}</h2>
        <p v-if="recover" class="error-line" role="alert">
          {{ $t('Your settings file is damaged. Confirm your player to save a private backup and restore settings. Battle history stays on this device.') }}
        </p>
        <template v-if="!folder">
          <p class="dim">
            {{ $t('In World of Tanks, set replay recording to') }} <b class="text-fg">{{ $t('All battles') }}</b> {{ $t('under Settings > General. Finish a battle, then select the game’s replays folder.') }}
          </p>
          <label for="path" class="block metric-label mt-5 mb-1">{{ $t('Replay folder') }}</label>
          <div class="tools">
            <input
              id="path"
              v-model="replaysDir"
              class="field grow"
              :disabled="detecting"
              placeholder="World_of_Tanks / replays"
            />
            <button class="btn" type="button" :disabled="detecting" @click="browseFolder">{{ $t('Browse') }}</button>
          </div>
          <button type="submit" class="btn primary w-full my-4" :disabled="detecting || !replaysDir.trim()">
            {{ detecting ? $t('Reading replays…') : $t('Find my player') }}<Icon v-if="!detecting" name="next" />
          </button>
        </template>
        <template v-else>
          <ReplayPlayers v-model="player" :folder="folder" />
          <p class="break-all my-4">{{ replaysDir.trim() }}</p>
          <div class="tools mb-4">
            <button
              type="button"
              class="btn"
              :disabled="saving"
              @click="
                folder = null;
                detectError = null;
              "
            >
              {{ $t('Back') }}
            </button>
            <button type="submit" class="btn primary grow" :disabled="saving || !player?.accountId">
              {{ saving ? $t('Saving…') : recover ? $t('Back up and open session') : $t('Open my session') }}<Icon v-if="!saving" name="next" />
            </button>
          </div>
        </template>
        <p v-if="detectError" class="error-line" role="alert">{{ $t(detectError) }}</p>
        <p class="note">
          {{ $t('Replay files and coaching stay on this computer. Hulldown uses Wargaming for player and vehicle data.') }}
        </p>
        <button type="button" class="action !px-0" @click="openPrivacy">{{ $t('Privacy policy ↗') }}</button>
        <button type="button" class="action" @click="emit('diagnostics')">{{ $t('Diagnostics') }}</button>
      </form>
    </article>
  </main>
</template>
<style scoped>
.start {
  overflow: auto;
  display: flex;
  padding: 22px;
  height: 100%;
}
article {
  width: min(1060px, 96%);
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  margin: auto;
  background: var(--card);
  border-block: 1px solid var(--control);
}
.brand {
  background: #10191e;
  color: #f7f4e9;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  font-size: 17px;
}
.ridge {
  width: 100%;
  margin-block: 28px;
  max-height: 242px;
}
.brand,
form {
  padding: clamp(24px, 3vw, 60px);
}
form {
  min-width: 0;
  align-self: center;
  line-height: 1.6;
}
@media (max-height: 600px) {
  .brand,
  form {
    padding: 22px 30px;
  }
  .ridge {
    max-height: 175px;
  }
}
</style>
