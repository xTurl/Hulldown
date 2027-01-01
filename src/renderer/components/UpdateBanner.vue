<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { UpdateAction, UpdateInfo, UpdateProgress } from '../../shared/types';
import { locale } from '../i18n';
import Icon from './Icon.vue';

const route = useRoute();
const info = ref<UpdateInfo | null>(null);
const progress = ref<UpdateProgress>();
const phase = computed(() => progress.value?.phase);
const dismissed = ref(false);
const pending = ref(false);
const mb = (n: number) => (n / 1e6).toLocaleString(locale.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const transfer = computed(() => {
  const p = progress.value;
  if (p?.phase === 'downloading' && p.total) return {
    percent: Math.floor(p.received * 100 / p.total), received: mb(p.received), total: mb(p.total),
  };
  return null;
});

let unsubscribe: (() => void) | undefined;
onMounted(async () => {
  try {
    unsubscribe = window.api.onUpdateProgress?.(p => { progress.value = p; });
    info.value = await window.api.checkForUpdates();
    progress.value ??= info.value?.progress;
  } catch { /* An offline update check should never interrupt startup. */ }
});
onUnmounted(() => unsubscribe?.());
watch(() => route.path, path => {
  if (path === '/settings' && progress.value) dismissed.value = false;
});

async function act(action: UpdateAction) {
  if (pending.value) return;
  pending.value = true;
  try {
    if (!await window.api.controlUpdate(action)) {
      progress.value = (await window.api.checkForUpdates())?.progress ?? { phase: 'error' };
    }
  } catch {
    progress.value = { phase: 'error' };
  } finally { pending.value = false; }
}

const open = (url: string) => window.api.openExternal(url);
</script>

<template>
  <section v-if="info && !dismissed" class="update-bar flex items-center flex-wrap gap-x-4 gap-y-2 px-4 py-2 bg-gold-bg border-b border-gold/30 text-sm shrink-0">
    <div class="flex items-center gap-2 min-w-0">
      <Icon class="text-gold" :name="phase === 'ready' ? 'ok' : phase === 'error' ? 'alert' : 'scan'" />
      <strong class="text-gold whitespace-nowrap">Hulldown {{ info.version }}</strong>
    </div>
    <div class="flex-1 min-w-44">
      <span role="status">
        <template v-if="phase === 'downloading'">{{ transfer ? $t('Downloading update') : $t('Preparing download…') }}</template>
        <template v-else-if="phase === 'verifying'">{{ $t('Verifying update…') }}</template>
        <template v-else-if="phase === 'ready'">{{ $t('Update ready. Restart when convenient.') }}</template>
        <template v-else-if="phase === 'installing'">{{ $t('Installing update. Hulldown will restart…') }}</template>
        <template v-else-if="phase === 'error'">{{ $t('Update failed. Try again or download the installer.') }}</template>
        <template v-else-if="phase === 'available'">{{ $t('A new version is available.') }}</template>
        <template v-else>{{ info.downloadUrl ? $t('Download the build for this system.') : $t('See available builds on the release page.') }}</template>
      </span>
      <template v-if="transfer">
        <span class="float-right text-xs tabular-nums">{{ transfer.received }} / {{ transfer.total }} MB · <b>{{ transfer.percent }}%</b></span>
        <progress class="block w-full mt-1" :aria-label="$t('Downloading update')" :value="transfer.percent" max="100" />
      </template>
    </div>
    <div class="flex items-center gap-3 text-xs">
      <template v-if="!phase">
        <button class="primary" @click="open(info.downloadUrl ?? info.releaseUrl)">{{ info.downloadUrl ? $t('Download') : $t('View release') }}</button>
        <button :aria-label="$t('Dismiss update')" @click="dismissed = true"><Icon name="close" /></button>
      </template>
      <button v-else-if="phase === 'downloading'" :disabled="pending" @click="act('cancel')">{{ $t('Cancel') }}</button>
      <template v-else-if="phase !== 'installing' && phase !== 'verifying'">
        <button @click="open(info.releaseUrl)">{{ $t('View release') }}</button>
        <button v-if="info.downloadUrl && phase !== 'ready'" @click="open(info.downloadUrl)">{{ $t('Download manually') }}</button>
        <button @click="dismissed = true">{{ $t('Later') }}</button>
        <button v-if="phase === 'ready'" class="primary" :disabled="pending" @click="act('install')">{{ $t('Restart and install') }}</button>
        <button v-else class="primary" :disabled="pending" @click="act('download')">{{ phase === 'error' ? $t('Retry') : $t('Update now') }}</button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.update-bar button { padding: .35rem .2rem; color: var(--muted); }
.update-bar button:hover { color: var(--fg); text-decoration: underline; }
.update-bar .primary { padding: .45rem .85rem; border-radius: .4rem; background: var(--gold); color: var(--surface); font-weight: 700; }
.update-bar .primary:hover { color: var(--surface); text-decoration: none; opacity: .9; }
progress { height: 5px; appearance: none; }
progress::-webkit-progress-bar { background: var(--line); border-radius: 6px; overflow: hidden; }
progress::-webkit-progress-value { background: var(--gold); }
</style>
