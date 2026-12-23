<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useConfigStore } from '../stores/config';
import ReplayPlayers from '../components/ReplayPlayers.vue';
import type { DetectedPlayer, ReplayFolderInfo } from '../../shared/types';

const emit = defineEmits<{ complete: [] }>();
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
    detectError.value = String(e);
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
        <p>Review your last session. Choose one thing to practise in your next five battles.</p>
      </div>
      <form @submit.prevent="!folder ? detect() : finish()">
        <span class="eyebrow">Setup · {{ !folder ? 1 : 2 }} of 2</span>
        <h2 class="display mt-4 mb-3">{{ !folder ? 'Find your replays' : folder.players.length === 1 ? 'Confirm your player' : folder.players.length ? 'Choose your player' : 'Check your folder' }}</h2>
        <p v-if="recover" class="error-line" role="alert">
          Your settings file is damaged. Confirm your player to save a private backup and restore settings.
          Battle history stays on this device.
        </p>
        <template v-if="!folder">
          <p class="dim">
            In World of Tanks, set replay recording to <b class="text-fg">All battles</b> under Settings → General.
            Finish a battle, then select the game’s replays folder.
          </p>
          <label for="path" class="block metric-label mt-5 mb-1">Replay folder</label>
          <div class="tools">
            <input
              id="path"
              v-model="replaysDir"
              class="field grow"
              :disabled="detecting"
              placeholder="World_of_Tanks / replays"
            />
            <button class="btn" type="button" :disabled="detecting" @click="browseFolder">Browse</button>
          </div>
          <button type="submit" class="btn primary w-full my-4" :disabled="detecting || !replaysDir.trim()">
            {{ detecting ? 'Reading replays…' : 'Find my player →' }}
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
              Back
            </button>
            <button type="submit" class="btn primary grow" :disabled="saving || !player?.accountId">
              {{ saving ? 'Saving…' : recover ? 'Back up and open session →' : 'Open my session →' }}
            </button>
          </div>
        </template>
        <p v-if="detectError" class="error-line" role="alert">{{ detectError }}</p>
        <p class="note">
          Replay files and coaching stay on this computer. Hulldown uses Wargaming for player and vehicle data.
        </p>
        <button type="button" class="action !px-0" @click="openPrivacy">Privacy policy ↗</button>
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
