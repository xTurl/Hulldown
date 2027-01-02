<script setup lang="ts">
import SessionForm from '../components/SessionForm.vue';
import BattleBrief from '../components/BattleBrief.vue';
import TankThumbnail from '../components/TankThumbnail.vue';
import TankTier from '../components/TankTier.vue';
import MasteryBadge from '../components/MasteryBadge.vue';
import { useWgAccount } from '../stores/wgAccount';
import CreditProgress from '../components/economy/CreditProgress.vue';
import { useCreditGoals } from '../stores/creditGoals';
import { usePersonalReserves } from '../composables/usePersonalReserves';
import { mapLabel, language } from '../i18n';
import { battleStatus } from '../utils/battleStatus';
import { computed, ref, shallowRef } from 'vue';
import { uiEvent } from '../diagnostics';
import type { SessionReview } from '../../shared/types';
import { ratingHint, wn8Label, clock, date, number } from '../utils/format';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { useScanStore } from '../stores/scan';
import { useBattleStore } from '../stores/battle';
import BattleSpotlight from '../components/BattleSpotlight.vue';
import WnxValue from '../components/WnxValue.vue';
import NextBattle from '../components/NextBattle.vue';
import PanelDialog from '../components/PanelDialog.vue';
import SessionCard from '../components/SessionCard.vue';
import SessionDetails from '../components/SessionDetails.vue';

const review = shallowRef<SessionReview | null>(null);
const scan = useScanStore();
const credits = useCreditGoals();
const wg = useWgAccount();
const reserves = usePersonalReserves();
const activeReserves = computed(() => reserves.value?.filter(r => r.state === 'ACTIVE') ?? []);
const latest = computed(() => review.value?.rows[0]);
const message = ref('');
const { openBattle } = useBattleStore();
const compact = ref(localStorage.getItem('hd-compact-monitor') === '1');
function toggleCompact() {
  compact.value = !compact.value;
  localStorage.setItem('hd-compact-monitor', compact.value ? '1' : '0');
}
const details = ref(false);
const previous = ref(false);
const changed = ref(false);
let generation = 0;
async function load() {
  const n = ++generation;
  const version = scan.battlesVersion;
  try {
    const result = await window.api.getSessionReview({ period: 'last', limit: 3 }, language.value);
    if (n !== generation) { uiEvent('monitor-view', 'cancel', { version }); return; }
    message.value = '';
    const b = latest.value,
      next = result.rows[0];
    changed.value = !!(
      b &&
      next &&
      (b.id !== next.id ||
        b.result !== next.result ||
        b.source !== next.source ||
        b.damage !== next.damage ||
        b.assist !== next.assist)
    );
    review.value = result;
    uiEvent('monitor-view', result.count ? 'ok' : 'empty', {
      version, count: result.combined.battles, total: result.total,
    });
  } catch (e) {
    uiEvent('monitor-view', n === generation ? 'error' : 'cancel', { version });
    if (n === generation) message.value = e instanceof Error ? e.message : String(e);
  }
}
void load();
useBattlesInvalidation(load);
</script>
<template>
  <div class="monitor-view">
    <div class="page screen">
      <header class="spread">
        <div class="tools">
          <h2 class="view-title">{{ $t('Monitor · Last session') }}</h2>
          <span class="dim" v-if="review?.startedAt">
            {{ $t('Started {0} · Battles included {1}/{2}', date.format(review.startedAt) + ' ' + clock.format(review.startedAt),
              review.combined.battles, review.total) }}
            <template v-if="review.combined.battles > review.reports.battles">
              · {{ $t('{0} from counters (≈)', number(review.combined.battles - review.reports.battles)) }}
            </template>
          </span>
        </div>
        <div v-if="latest" class="tools">
          <span v-if="review?.lastChange" class="dim"
            >{{ $t('Change after') }} {{ mapLabel(latest.mapName) }} · {{ clock.format(latest.playedAt) }}</span
          >
          <button class="btn" :aria-pressed="compact" @click="toggleCompact">{{ $t('Compact view') }}</button>
          <button class="btn" @click="details = true">{{ $t('Details') }}</button>
        </div>
      </header>
      <template v-if="!compact">
      <div v-if="wg.data && (activeReserves.length || credits.pinned)" class="wallet note">
        <router-link class="action" to="/economy?tab=overview">{{ $t('WG wallet') }} · {{ clock.format(wg.data.syncedAt) }}</router-link>
        <div v-if="activeReserves.length" class="reserves">
          <span v-for="r in activeReserves" :key="r.id">
            {{ r.label }} <b v-if="r.expires">{{ $t('Expires') }} {{ clock.format(r.expires) }}</b>
          </span>
        </div>
        <span v-if="wg.message" class="negative" role="status">{{ $t(wg.message) }}</span>
      </div>
      <router-link v-else-if="credits.pinned && !credits.needsBalance && wg.message && wg.state.issue !== 'unavailable'" class="note" to="/settings?section=wg">
        {{ $t(wg.message) }} {{ $t('Showing the local balance.') }}
      </router-link>
      <div v-if="credits.failed" class="error-line spread" role="alert">
        {{ $t('Could not update credit goals.') }} <button class="btn" @click="credits.refresh">{{ $t('Retry') }}</button>
      </div>
      <router-link v-else-if="credits.needsBalance && credits.pinned" class="credit-link" to="/economy?tab=goals">
        {{ $t('Reconnect WG or enter a local balance to track progress.') }}
      </router-link>
      <router-link v-else-if="credits.plan && credits.pinned" class="credit-link" to="/economy?tab=goals"
        :title="$t('Credit goals')" aria-live="polite">
        <CreditProgress compact :name="credits.pinned.name" :balance="credits.plan.balance" :target="credits.pinned.target" />
      </router-link>
      </template>
      <div v-if="message" class="error-line spread" role="alert">{{ $t(message) }} <button class="btn" @click="load">{{ $t('Retry') }}</button></div>
      <template v-if="review && latest">
        <SessionCard :review="review" monitor />
        <SessionForm v-if="review.form?.length" :signals="review.form" />
      <BattleBrief :review="review" />
        <p v-if="compact" class="tools">
          <button class="action" @click="openBattle(latest)">{{ clock.format(latest.playedAt) }} · {{ latest.tankName }} · {{ mapLabel(latest.mapName) }}</button>
          {{ $t(battleStatus(latest, scan.lastScan || Date.now())) }}
          <b v-if="latest.result !== 'incomplete'">{{ latest.statsEstimated ? '≈' : '' }}{{ $t('{0} damage · {1} assisted', number(latest.damage), number(latest.assist)) }}</b>
        </p>
        <div v-else class="layout">
          <BattleSpotlight
            :single="review.count === 1"
            :battle="latest"
            latest
            monitor
            :class="{ changed }"
            @animationend="changed = false"
            @open="openBattle"
          >
            <button v-if="review.rows.length > 1" class="action" @click="previous = true">
              {{ $t('Previous battles (') }}{{ review.rows.length - 1 }})
            </button>
          </BattleSpotlight>
          <NextBattle :review="review" monitor @open="openBattle" />
        </div>
        <PanelDialog v-if="previous" :title="$t('Previous battles')" @close="previous = false">
          <button class="previous" v-for="b in review.rows.slice(1)" :key="b.id" @click="openBattle(b)">
            <span class="flex items-center gap-2">
              <TankThumbnail :image-key="b.tankKey" :type="b.tankType" />
              <TankTier :image-key="b.tankKey" :tier="b.tankTier" :tank-id="b.tankId" />
              {{ b.tankName }} · {{ mapLabel(b.mapName) }} · {{ clock.format(b.playedAt) }}
              <MasteryBadge :rank="b.markOfMastery" />
            </span>
            <b :class="b.result">{{ $t(battleStatus(b, scan.lastScan || Date.now())) }}</b>
            <span v-if="b.result !== 'incomplete'"
              >{{ b.statsEstimated ? $t('Est. ') : '' }}{{ number(b.damage) }} {{ $t('damage ·') }} <span :title="ratingHint('WN8', b.wn8 != null && b.statsEstimated)">{{ wn8Label(b.wn8) }} WN8</span> ·
              <WnxValue :value="b.wnx" :estimated="b.statsEstimated" :fallback="b.wnxFallback" /> WNX</span
            >
          </button>
        </PanelDialog>
        <PanelDialog v-if="details" :title="$t('Last session · All tanks')" @close="details = false">
          <div class="space-y-3">
            <SessionDetails
              v-if="review.combined.battles"
              :stats="review.combined"
              :full="review.reports.battles"
              :estimated="review.wnxEstimated"
            />
            <p>
              {{ review.reports.battles }} {{ $noun(review.reports.battles, 'full report') }} ·
              {{ review.combined.battles - review.reports.battles }} {{ $t('recovered from counters ·') }}
              {{ review.total - review.combined.battles }} {{ $t('unresolved') }}
            </p>
            <p>
              {{ $t('Session credit totals and drills use full reports. Changes compare this session with and without its latest battle, only when all reports are complete.') }}
            </p>
            <p class="note">{{ $t('A gap of more than 30 minutes between Random Battle starts begins a new session.') }}</p>
          </div>
        </PanelDialog>
      </template>
      <div v-else-if="!message && !scan.error" class="blank">
        <img src="../assets/ridge.svg" alt="" class="mx-auto max-h-44" />
        <h3>{{ review ? $t('Waiting for a Random Battle') : $t('Reading your session…') }}</h3>
        <router-link class="action" to="/settings">{{ $t('Check replay settings') }}</router-link>
      </div>
    </div>
  </div>
</template>
<style scoped>
.wallet { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 6px 12px }
.wallet .negative { grid-column: 1 / -1 }
.reserves { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(224px, 100%), 1fr)); gap: 8px }
.reserves span { padding-left: 12px; border-left: 1px solid var(--control); overflow-wrap: anywhere }
.reserves b { display: inline-block; color: var(--fg) }
.credit-link {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 8px 14px;
  border-left: 3px solid var(--gold);
  background: var(--gold-bg);
}
.credit-link:hover { background: var(--card-hover) }
.monitor-view {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  isolation: isolate;
}
/* The panorama fills only the space the live results leave on the monitor. */
.monitor-view::after {
  content: '';
  flex: 1;
  z-index: -1;
  background: url('../assets/convoy.webp') center 79% / cover no-repeat;
  mask-image: linear-gradient(transparent, black 62%);
}
.screen {
  padding-block: clamp(12px, 1.8vh, 60px);
  display: grid;
  gap: clamp(12px, 2.35vh, 50px);
  grid-template-columns: minmax(0, 1fr);
}
header .dim {
  font-size: clamp(13px, 1.08vw, 19px);
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: clamp(24px, 3vw, 48px);
  margin-top: 0.8vh;
  font-size: clamp(16px, 1.5vw, 26px);
  align-items: start;
}
.previous {
  display: grid;
  align-items: center;
  grid-template-columns: 1fr auto;
  width: 100%;
  text-align: left;
  min-height: 60px;
  padding: 12px;
  gap: 6px;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--line);
}
.previous:hover {
  background: var(--card-hover);
}
.previous b {
  text-transform: capitalize;
}
.changed {
  animation: arrival 1.4s ease-out;
}
@keyframes arrival {
  from {
    background-color: var(--gold-bg);
  }
}
@media (max-height: 740px) {
  .screen {
    padding-block: 10px;
    gap: 8px;
  }
  .layout {
    margin-top: 0;
    gap: 2.5vw;
    font-size: 16px;
  }
  .screen:has(.wallet, .credit-link) :deep(.figures.monitor) { padding-block: 6px }
  .screen:has(.wallet, .credit-link) :deep(.figures.monitor dd) { font-size: min(5.5vw, 8.5vh) }
  .screen:has(.wallet, .credit-link) :deep(.spotlight.monitor .display) { font-size: min(5vw, 7.5vh); margin-block: 4px }
  .screen:has(.wallet, .credit-link) :deep(.spotlight.monitor .life) { font-size: min(2.6vw, 4.5vh) }
}
@media (max-height: 560px) {
  .screen:has(.wallet, .credit-link) { padding-block: 4px; gap: 4px }
  .screen:has(.wallet, .credit-link) :deep(.figures.monitor) { padding-block: 3px }
  .screen:has(.wallet, .credit-link) :deep(.spotlight.monitor dl) { margin-block: 4px }
  .screen:has(.wallet, .credit-link) :deep(.monitor .lesson h4) { margin-block: 4px }
}
@media (max-width: 1100px) {
  header.spread,
  header .tools {
    gap: 8px;
  }
  .view-title {
    font-size: 24px;
  }
}
@media (max-width: 840px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
