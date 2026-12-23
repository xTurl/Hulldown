<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import type { BattleRecord, SessionReview } from '../../shared/types';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { clock, date, number } from '../utils/format';
import { useBattlesInvalidation } from '../composables/useBattlesInvalidation';
import { useScanStore } from '../stores/scan';
import BattleDebriefModal from '../components/BattleDebriefModal.vue';
import BattleSpotlight from '../components/BattleSpotlight.vue';
import NextBattle from '../components/NextBattle.vue';
import PanelDialog from '../components/PanelDialog.vue';
import SessionCard from '../components/SessionCard.vue';
import SessionDetails from '../components/SessionDetails.vue';

const review = shallowRef<SessionReview | null>(null);
const scan = useScanStore();
const latest = computed(() => review.value?.rows[0]);
const message = ref('');
const selected = ref<BattleRecord | null>(null);
const details = ref(false);
const previous = ref(false);
const changed = ref(false);
let generation = 0;
async function load() {
  const n = ++generation;
  try {
    const result = await window.api.getSessionReview({ period: 'last', limit: 3 });
    if (n !== generation) return;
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
  } catch (e) {
    if (n === generation) message.value = String(e);
  }
}
void load();
useBattlesInvalidation(load);
</script>
<template>
  <div class="page screen">
    <header class="spread">
      <div class="tools">
        <h2 class="view-title">Last session</h2>
        <span class="dim" v-if="review?.startedAt"
          >{{ date.format(review.startedAt) }} · {{ clock.format(review.startedAt) }} start ·
          {{ review.combined.battles }}/{{ review.total }} included</span
        >
      </div>
      <div v-if="latest" class="tools">
        <span v-if="review?.lastChange" class="dim"
          >Change after {{ normalizeMapName(latest.mapName) }} · {{ clock.format(latest.playedAt) }}</span
        >
        <button class="btn" @click="details = true">Details</button>
      </div>
    </header>
    <div v-if="message" class="error-line">{{ message }} <button class="btn" @click="load">Retry</button></div>
    <template v-if="review && latest">
      <SessionCard :review="review" monitor />
      <div class="layout">
        <BattleSpotlight
          :single="review.count === 1"
          :battle="latest"
          latest
          monitor
          :class="{ changed }"
          @animationend="changed = false"
          @open="selected = $event"
        >
          <button v-if="review.rows.length > 1" class="action" @click="previous = true">
            Previous battles ({{ review.rows.length - 1 }})
          </button>
        </BattleSpotlight>
        <NextBattle :review="review" monitor @open="selected = $event" />
      </div>
      <PanelDialog v-if="previous" title="Previous battles" @close="previous = false">
        <button class="previous" v-for="b in review.rows.slice(1)" :key="b.id" @click="selected = b">
          <span>{{ clock.format(b.playedAt) }} · {{ normalizeMapName(b.mapName) }} · {{ b.tankName }}</span>
          <b :class="b.result">{{ b.result === 'incomplete' ? 'Pending' : b.result }}</b>
          <span v-if="b.result !== 'incomplete'"
            >{{ b.statsEstimated ? 'Est. ' : '' }}{{ number(b.damage) }} damage · {{ b.wn8 ?? '—' }} WN8</span
          >
        </button>
      </PanelDialog>
      <PanelDialog v-if="details" title="Last session · All tanks" @close="details = false">
        <div class="space-y-3">
          <SessionDetails
            v-if="review.combined.battles"
            :stats="review.combined"
            :full="review.reports.battles"
          />
          <p>
            {{ review.reports.battles }} full {{ review.reports.battles === 1 ? 'report' : 'reports' }} ·
            {{ review.combined.battles - review.reports.battles }} recovered from counters ·
            {{ review.total - review.combined.battles }} unresolved
          </p>
          <p>
            Credits and drills use full reports. Changes compare this session with and without its latest
            battle, only when all reports are complete.
          </p>
          <p class="note">A gap of more than 30 minutes between Random Battle starts begins a new session.</p>
        </div>
      </PanelDialog>
    </template>
    <div v-else-if="!message && !scan.error" class="blank">
      <img src="../assets/ridge.svg" alt="" class="mx-auto max-h-44" />
      <h3>{{ review ? 'Waiting for a Random Battle' : 'Reading your session…' }}</h3>
      <router-link class="action" to="/settings">Check replay settings</router-link>
    </div>
    <BattleDebriefModal v-if="selected" :battle="selected" @close="selected = null" />
  </div>
</template>
<style scoped>
.screen {
  padding-block: clamp(12px, 2.45vh, 60px);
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
  gap: 4vw;
  margin-top: 0.8vh;
  font-size: clamp(16px, 1.5vw, 26px);
  align-items: start;
}
.previous {
  display: grid;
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
    gap: 12px;
  }
  .layout {
    margin-top: 0;
    gap: 2.5vw;
    font-size: 16px;
  }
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
