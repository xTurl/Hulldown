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
      <h3 class="font-semibold text-fg">{{ $t('About Hulldown') }}</h3>
      <span class="text-muted text-xs">v{{ version }}</span>
    </div>
    <p class="text-muted">
      {{ $t('© 2026 Krzysztof (xTurl). Independent project. Hulldown code is available under the MIT license.') }}
    </p>
    <div class="flex flex-wrap gap-x-4 text-gold">
      <button @click="openExternal('https://github.com/xTurl/Hulldown')">{{ $t('Source on GitHub ↗') }}</button>
      <button @click="openExternal('https://github.com/xTurl/Hulldown-releases/releases')">{{ $t('Releases ↗') }}</button>
      <button @click="openExternal('https://discord.gg/jFCBdcpzgD')">Discord ↗</button>
    </div>
    <h3 class="font-semibold text-fg border-t border-line pt-4">{{ $t('Data sources and credits') }}</h3>
    <dl class="sources text-muted">
      <dt><button @click="openExternal('https://developers.wargaming.net/reference/all/wot/account/info/')">Wargaming ↗</button></dt>
      <dd>{{ $t('Public player and tank statistics, vehicle details, equipment and perk icons, and World of Tanks news.') }} {{ $t('Optional sign-in adds your WG wallet, garage and personal reserves.') }}</dd>
      <dt><button @click="openExternal('https://modxvm.com/en/wn8-expected-values/')">XVM ↗</button></dt>
      <dd>{{ $t('Expected values for each tank used to calculate WN8.') }}</dd>
      <dt><button @click="openExternal('https://tomato.gg/wnx')">Tomato.gg ↗</button></dt>
      <dd>{{ $t('Expected values, formula and colour scale for WNX. The built-in guides also use EU equipment and crew perk statistics.') }}</dd>
    </dl>
    <p class="text-muted">{{ $t('Hulldown calculates both ratings on your computer. It sends no player IDs or replays to XVM or Tomato.gg.') }}</p>
    <h3 class="font-semibold text-fg border-t border-line pt-4">{{ $t('Privacy and local data') }}</h3>
    <p class="text-muted">
      {{ $t('Your replays, profile, battle history and cached reports stay on this computer. Hulldown checks GitHub for updates.') }}
    </p>
    <p class="text-muted">
      {{ $t('Coaching runs locally. Clearing the WG cache or rescanning files preserves your reports. You can remove a legacy key separately in Data & privacy. Recovery backups may still contain the key.') }}
    </p>
    <p class="text-muted">
      {{ $t('To remove the entire profile, close the app and delete') }} <code>%APPDATA%\hulldown</code> {{ $t('on Windows or') }} <code>~/.config/hulldown</code> {{ $t('on Linux. This permanently deletes settings, backups, history, reports and drills for') }} <b>{{ $t('all players') }}</b>{{ $t('. Only battles with available replay files can be imported again.') }}
    </p>
    <p class="text-muted">{{ $t('For privacy requests, send Krzysztof a private message on the Hulldown Discord.') }}</p>
    <button class="text-gold" @click="openExternal('https://hulldown.app/privacy/')">{{ $t('Privacy policy ↗') }}</button>
    <div class="border-t border-line pt-4">
      <p class="text-muted">{{ $t('Game data provided by Wargaming. Hulldown is independent of Wargaming.') }}</p>
      <p class="text-muted text-xs mt-1">{{ $t('© Wargaming.net. All rights reserved.') }}</p>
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
          {{ $t('Wargaming Support ↗') }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.sources { display: grid; grid-template-columns: max-content 1fr; gap: 4px 20px; align-items: center; }
.sources button { color: var(--gold); font-weight: 600; }
@media (max-width: 760px) {
  .sources { grid-template-columns: 1fr; gap: 0; }
  .sources dd { margin-bottom: 8px; }
}
button {
  min-height: 44px;
}
button:hover {
  text-decoration: underline;
}
</style>
