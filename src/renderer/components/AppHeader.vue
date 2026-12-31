<script setup lang="ts">
import { useWgAccount } from '../stores/wgAccount';
import { markProblem } from '../diagnostics';
import { accountRatings } from './trend-values';
import { tr } from '../i18n';
import { number } from '../utils/format';
import LanguagePicker from './LanguagePicker.vue';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useConfigStore } from '../stores/config';
import { usePlayerStore } from '../stores/player';
import { useScanStore } from '../stores/scan';
import { useTanksStore } from '../stores/tanks';
import { useToastStore } from '../stores/toast';
import type { DetectedPlayer } from '../../shared/types';
import Icon from './Icon.vue';

const config = useConfigStore(),
  player = usePlayerStore(),
  tanks = useTanksStore(),
  scan = useScanStore(),
  toast = useToastStore();
const route = useRoute(),
  router = useRouter();
const links = [
  ['/', 'Session', 'session'],
  ['/tanks', 'Tanks', 'tanks'],
  ['/analytics', 'Trends', 'trends'],
  ['/economy', 'Economy', 'coins'],
  ['/coach', 'Coach', 'coach'],
] as const;
const marked = ref<HTMLElement>();
const markNotice = ref('');
let markTimer: ReturnType<typeof setTimeout>;
const menu = ref<HTMLDetailsElement>();
const switching = ref(false);
const accounts = ref<DetectedPlayer[]>([]);
const menuOpen = ref(false);
const wg = useWgAccount();
const syncing = ref(false);
const partialStats = 'WG returned incomplete tank statistics. Sync again to update the ratings.';
const accountLag = 'WN8 and WNX use tank statistics. Wargaming may update your account battle count later. Try syncing again in a few minutes.';
const ratings = computed(() => player.playerInfo && accountRatings(player.playerInfo));
const returnPath = ref('/');
const monitor = computed(() => route.path === '/monitor');
const status = computed(() =>
  scan.error
    ? scan.partial ? 'Some files skipped' : 'Scan failed'
    : scan.scanning
      ? 'Scanning…'
      : config.config?.autoRefresh === false
        ? 'Paused'
        : scan.lastScan
          ? tr('Scanned ') + new Date(scan.lastScan).toLocaleTimeString('en-GB')
          : 'Waiting for scan',
);
const isCurrent = (p: DetectedPlayer) => p.accountId === config.config?.accountId && p.region === config.config?.region;
watch(
  [() => config.config?.replaysDir, () => scan.lastScan, menuOpen],
  async ([dir, lastScan, open], [previous], cleanup) => {
    if (dir !== previous) accounts.value = [];
    if (!open || !lastScan) return;
    let stale = false;
    cleanup(() => { stale = true; });
    const names = await window.api.detectAllPlayers().catch(() => []);
    if (!stale) accounts.value = names.filter(p => p.accountId);
  },
);
async function switchPlayer(p: DetectedPlayer) {
  if (switching.value || !config.config || !p.accountId) return;
  switching.value = true;
  try {
    if ((await router.push('/')) && route.path !== '/') return;
    await config.saveConfig({ ...config.config, accountId: p.accountId, region: p.region, username: p.playerName });
    tanks.reset();
    player.reset();
    scan.invalidateBattles();
    void player.fetchPlayerInfo();
    toast.success(tr('Switched to ') + p.playerName);
  } catch (e) {
    toast.error(String(e));
  } finally {
    switching.value = false;
    close();
  }
}
async function manualScan() {
  const result = await scan.scan();
  if (result && !result.errors) toast.scan(result);
}
async function mark() {
  const syncError = player.error ? 'player:info' : tanks.error ? 'tanks:list' : undefined;
  const saved = await markProblem(route.matched.at(-1)?.path, menu.value?.open ? syncError : undefined);
  close();
  markNotice.value = tr(saved ? 'Problem marked. Save the TXT in Settings → Diagnostics.'
    : 'Could not mark the problem. Check Diagnostics in Settings.');
  // A modal dialog is above every z-index. Keep the confirmation in the same top layer.
  // A second marker can follow the first while its notice is still open.
  // Reinsert it above a dialog opened in the meantime.
  if (marked.value?.matches(':popover-open')) marked.value.hidePopover();
  marked.value?.showPopover();
  clearTimeout(markTimer);
  markTimer = setTimeout(() => marked.value?.hidePopover(), 3200);
}
async function sync() {
  close();
  syncing.value = true;
  const owner = config.config;
  try {
    await Promise.all([player.fetchPlayerInfo(true), tanks.fetchTankList(true), wg.run('sync')]);
    if (owner?.accountId !== config.config?.accountId || owner?.region !== config.config?.region) return;
    const err = player.error || tanks.error;
    if (err) toast.error(err);
    else if (wg.state.linked && wg.message) toast.error(wg.message);
    else if (player.playerInfo?.tankStatsPartial) toast.show(partialStats);
    else if (player.playerInfo?.xvmStale) toast.show('WG synced. XVM unavailable, ratings may be missing or out of date.');
    else if (ratings.value?.exceedsTotal) toast.show(accountLag);
    else toast.success('Wargaming stats updated');
  } catch (e) {
    toast.error(String(e));
  } finally {
    syncing.value = false;
  }
}
function close() {
  if (menu.value) menu.value.open = false;
}
function outside(e: Event) {
  if (!menu.value?.contains(e.target as Node)) close();
}
function escape(e: KeyboardEvent) {
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyM') {
    e.preventDefault();
    if (!e.repeat) void mark();
    return;
  }
  if (e.key !== 'Escape' || document.querySelector('dialog[open],[aria-modal="true"]')) return;
  if (menu.value?.open) {
    close();
    menu.value.querySelector('summary')?.focus();
  } else if (monitor.value) void router.push(returnPath.value);
}
watch(
  () => route.fullPath,
  (_, from) => {
    if (monitor.value && !from.startsWith('/monitor') && !from.startsWith('/battle/')) returnPath.value = from;
    close();
  },
);
onMounted(() => {
  document.addEventListener('click', outside);
  document.addEventListener('keydown', escape);
});
onUnmounted(() => {
  clearTimeout(markTimer);
  document.removeEventListener('click', outside);
  document.removeEventListener('keydown', escape);
});
</script>
<template>
  <div ref="marked" popover="manual" class="mark-notice" role="status">{{ markNotice }}</div>
  <header v-show="route.name !== 'battle'" class="top">
    <div class="frame">
      <router-link class="brand" to="/" aria-label="Hulldown"
        ><img src="../assets/logo-icon.svg" width="40" height="30" alt="" /><span>HULLDOWN</span></router-link
      >
      <nav v-if="!monitor" :aria-label="$t('Main')">
        <router-link
          v-for="[to, label, icon] in links"
          :key="to"
          :to="to"
          :class="{
            active:
              route.path === to ||
              (to === '/tanks' && (route.path.startsWith('/tanks/') || route.path === '/compare')) ||
              (to === '/coach' && route.path === '/tutorials'),
          }"
        >
          <Icon :name="icon" />{{ $t(label) }}
        </router-link>
      </nav>
      <button
        class="action scan"
        :class="{ failed: scan.error, paused: config.config?.autoRefresh === false }"
        :disabled="scan.scanning"
        :title="scan.error || $t(status) + ' · ' + $t('Scan replays now')"
        :aria-label="$t('Scan replays')"
        @click="manualScan"
      >
        <i /><span>{{ $t(status) }}</span> <Icon name="scan" />
      </button>
      <router-link class="btn" :to="monitor ? returnPath : '/monitor'"
        ><Icon name="monitor" />{{ monitor ? $t('Exit monitor') : 'Monitor' }}</router-link
      >
      <details ref="menu" @toggle="menuOpen = !!menu?.open" @click="($event.target as HTMLElement).closest('a') && close()">
        <summary class="action" :aria-label="$t('Player and settings')">
          <b class="avatar" aria-hidden="true">{{ config.config?.username?.[0]?.toUpperCase() || 'H' }}</b>
          <span>{{ config.config?.username || $t('Account') }}</span
          ><Icon name="down" />
        </summary>
        <div class="sheet">
          <b>{{ config.config?.username }} · {{ config.config?.region }}</b>
          <table v-if="ratings" class="ratings">
            <thead class="note">
              <tr>
                <th scope="col">{{ $t('Metric') }}</th>
                <th scope="col">{{ $t('Result') }}</th>
                <th scope="col">{{ $t('Battles used') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in ratings.rows" :key="row.name">
                <th scope="row">{{ row.name }}</th>
                <td class="font-bold" :title="row.fallback ? $t('Tomato.gg uses fallback values for some tanks in this sample.') : undefined">
                  {{ row.score ?? '—' }}{{ row.fallback ? '*' : '' }}
                </td>
                <td>{{ row.battles == null ? $t('No data') : number(row.battles) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colspan="2">{{ $t('Battles on WG account') }}</th>
                <td>{{ number(ratings.total) }}</td>
              </tr>
            </tfoot>
          </table>
          <p v-if="ratings?.exceedsTotal" class="note">{{ $t(accountLag) }}</p>
          <p v-if="player.error || tanks.error" class="negative">{{ $error(player.error || tanks.error) }}</p>
          <p v-else-if="player.playerInfo?.tankStatsPartial" class="note">{{ $t(partialStats) }}</p>
          <button :disabled="syncing" @click="sync">{{ syncing ? $t('Syncing…') : $t('Sync WG data') }}</button>
          <template v-if="accounts.some(a => !isCurrent(a))">
            <hr />
            <p class="metric-label">{{ $t('Switch player') }}</p>
            <button
              v-for="a in accounts"
              :key="a.region + a.accountId"
              :disabled="switching || isCurrent(a)"
              @click="switchPlayer(a)"
            >
              {{ a.playerName }} · {{ a.region }} · {{ a.accountId }}
            </button>
          </template>
          <hr />
          <button @click="mark" aria-keyshortcuts="Control+Shift+M">{{ $t('Mark problem') }}</button>
          <LanguagePicker />
          <router-link to="/settings">{{ $t('Settings') }}</router-link>
          <router-link to="/tutorials">{{ $t('Guides & mechanics') }}</router-link>
          <router-link to="/news">{{ $t('News') }}</router-link>
          <router-link to="/settings?section=about">{{ $t('About Hulldown') }}</router-link>
        </div>
      </details>
    </div>
  </header>
</template>
<style scoped>
.mark-notice {
  inset: auto 16px 16px auto;
  padding: 12px 16px;
  max-width: min(390px, 85vw);
  background: var(--card);
  border: 1px solid var(--gold);
  color: var(--fg);
  border-radius: 6px;
  pointer-events: none;
  box-shadow: 0 6px 25px #0005;
}
.top {
  background: color-mix(in srgb, var(--card) 72%, var(--surface));
  border-bottom: 1px solid var(--line);
  z-index: 10;
  flex-shrink: 0;
}
.frame,
nav,
nav a,
.brand {
  display: flex;
  align-items: center;
}
.frame {
  height: 68px;
  gap: clamp(10px, 1.35vw, 22px);
}
.brand {
  font: 800 28px/1 var(--display);
  letter-spacing: -0.02em;
  gap: 8px;
  margin-right: 1.5vw;
  min-height: 44px;
}
nav {
  height: 100%;
  gap: 3px;
}
nav a {
  height: 100%;
  gap: 9px;
  position: relative;
  padding-inline: clamp(6px, 1.25vw, 22px);
  font-weight: bold;
  color: var(--muted);
}
nav a:hover,
nav a.active {
  color: var(--gold);
}
nav a.active {
  background: linear-gradient(transparent 25%, var(--gold-bg));
}
nav a.active:after {
  content: '';
  position: absolute;
  inset: auto 0 -1px;
  height: 3px;
  background: var(--gold);
}
.scan {
  margin-left: auto;
  font-weight: 400;
  font-size: 12px;
  padding: 0;
}
.scan i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--good);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--good) 10%, transparent);
  margin-right: 3px;
}
.scan.paused i, .scan.failed i {
  box-shadow: none;
  background: var(--muted);
}
.scan.failed i {
  background: var(--bad);
}
.scan svg {
  width: 16px;
}
.frame > .btn {
  background-color: var(--sub);
}
.avatar {
  display: grid;
  place-items: center;
  height: 32px;
  width: 32px;
  border-radius: 50%;
  background-color: var(--gold-bg);
  color: var(--gold);
  border: 1px solid color-mix(in srgb, var(--gold) 36%, transparent);
}
details {
  position: relative;
}
summary.action {
  list-style: none;
  cursor: pointer;
  padding: 0;
  color: var(--fg);
  gap: 10px;
}
summary span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 160px;
}
.sheet {
  overflow-wrap: anywhere;
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: min(332px, 100vw - 2 * var(--gutter));
  padding: 14px 18px;
  background: var(--card);
  border: 1px solid var(--control);
  border-radius: var(--radius);
  box-shadow: 0 24px 46px #0006;
  max-height: 80vh;
  overflow: auto;
}
.ratings {
  width: 100%;
  margin-block: 8px;
  overflow-wrap: normal;
  text-align: right;
}
.ratings :is(th, td) {
  padding-block: 2px;
}
.ratings th {
  font-weight: normal;
}
.ratings th + th {
  padding-left: 12px;
}
.ratings th:first-child {
  text-align: left;
}
.ratings tfoot {
  border-top: 1px solid var(--line);
}
.ratings tfoot th {
  white-space: nowrap;
}
.sheet button,
.sheet a {
  display: block;
  width: 100%;
  min-height: 44px;
  text-align: left;
  padding-block: 10px;
}
.sheet :is(a, button):hover {
  color: var(--gold);
}
hr {
  border-color: var(--line);
  margin: 7px 0;
}
@media (max-width: 1370px) {
  summary span {
    max-width: 130px;
  }
  .brand {
    margin: 0;
  }
  nav a {
    padding: 0 7px;
  }
  .frame {
    gap: 12px;
  }
}
@media (max-width: 1180px) {
  summary span {
    display: none;
  }
  .brand {
    font-size: 22px;
  }
  .brand img {
    width: 34px;
  }
}
@media (max-width: 1090px) {
  nav svg { display: none; }
}
@media (max-width: 990px) {
  .brand span,
  .scan span {
    display: none;
  }
  .scan { min-width: 44px; }
}
@media (max-height: 800px) {
  .frame {
    height: 52px;
  }
}
@media (max-width: 790px) {
  .frame { height: auto; flex-wrap: wrap; gap: 0 10px; padding-block: 3px }
  nav { order: 5; width: 100%; justify-content: space-between; height: 44px; font-size: 13px }
  nav a { padding-inline: 2px }
  .frame .btn { padding-inline: 8px }
  .frame .btn svg { display: none }
  summary.action { padding-inline: 0 }
  .frame .brand img { width: 36px }
  .frame .brand span { display: inline; }
}
@media (max-width: 365px) {
  nav { font-size: 12px }
  .frame .brand span { display: none }
}
</style>
