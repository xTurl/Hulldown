<script setup lang="ts">
import { useConfigStore } from '../stores/config';

defineProps<{ version: string }>();
const config = useConfigStore();
const games: Record<string, string> = {
  EU: 'https://worldoftanks.eu/',
  NA: 'https://worldoftanks.com/',
  ASIA: 'https://worldoftanks.asia/',
};
const openExternal = (url: string) => window.api.openExternal(url);
</script>

<template>
  <section class="mt-4 p-5 border-t border-line text-sm space-y-3">
    <div class="flex items-center justify-between gap-3">
      <h3 class="font-semibold text-fg">About Hulldown</h3>
      <span class="text-muted text-xs">v{{ version }}</span>
    </div>
    <p class="text-muted">
      © 2026 Krzysztof (xTurl). Independent project. Hulldown code is available under the MIT license.
    </p>
    <div class="flex flex-wrap gap-x-4 text-gold">
      <button @click="openExternal('https://github.com/xTurl/Hulldown')">Source on GitHub ↗</button>
      <button @click="openExternal('https://github.com/xTurl/Hulldown-releases/releases')">Releases ↗</button>
      <button @click="openExternal('https://discord.gg/jFCBdcpzgD')">Discord ↗</button>
    </div>
    <h3 class="font-semibold text-fg border-t border-line pt-4">Privacy and local data</h3>
    <p class="text-muted">
      Your replay files stay on this computer. Hulldown stores your profile, battle history and cached reports
      locally. It uses Wargaming for account and vehicle data, XVM for rating values and GitHub for updates.
    </p>
    <p class="text-muted">
      Coaching runs locally. Clearing the WG cache or rescanning files preserves your reports.
      You can remove a legacy key separately in Data &amp; privacy. Recovery backups may still contain the key.
    </p>
    <p class="text-muted">
      To remove the entire profile, close the app and delete <code>%APPDATA%\hulldown</code> on Windows
      or <code>~/.config/hulldown</code> on Linux. This permanently deletes settings, backups, history,
      reports and drills for <b>all players</b>. Only battles with available replay files can be imported again.
    </p>
    <p class="text-muted">For privacy requests, send Krzysztof a private message on the Hulldown Discord.</p>
    <button class="text-gold" @click="openExternal('https://hulldown.app/privacy/')">Privacy policy ↗</button>
    <div class="border-t border-line pt-4">
      <p class="text-muted">Game data provided by Wargaming. Hulldown is independent of Wargaming.</p>
      <p class="text-muted text-xs mt-1">© Wargaming.net. All rights reserved.</p>
      <div class="flex flex-wrap gap-3 mt-4">
        <button
          class="px-3 border border-gold/40 rounded-lg text-gold"
          @click="openExternal(games[config.config?.region ?? 'EU'] || games.EU)"
        >
          World of Tanks ↗
        </button>
        <button
          class="px-3 border border-line rounded-lg text-fg"
          @click="openExternal('https://wargaming.net/support/en/products/wot/')"
        >
          Wargaming Support ↗
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
button {
  min-height: 44px;
}
button:hover {
  text-decoration: underline;
}
</style>
