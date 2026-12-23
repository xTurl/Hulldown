<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import type { BattleRecord, BattleDebrief } from '../../shared/types';
import type { Goal } from '../../shared/types/drill';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { number, signed, clock, date, duration, assistedRating } from '../utils/format';
import { masteryLabel } from '../utils/tankDisplay';
import { attemptLabel, completion, isReport } from '../utils/drill';
import PanelDialog from './PanelDialog.vue';

const props = defineProps<{ battle: BattleRecord; savedAttempt?: { battle: BattleRecord; goal: Goal } }>();
defineEmits<{ close: [] }>();
const archived = ref<BattleDebrief | null>(null);
const report = ref<BattleDebrief | null>(null);
const error = ref('');
const pending = computed(() => props.battle.result === 'incomplete');
const full = computed(() => isReport(props.battle));
const eligible = computed(() => full.value && props.battle.bonusType === 1);
const source = computed(() => {
  if (pending.value) return 'Pending · Group counters may contribute to session totals';
  if (props.battle.statsEstimated)
    return props.battle.source === 'dossier' ? 'Estimate from local counters' : 'Estimate from Wargaming counters';
  return props.battle.source === 'report' ? 'Full garage report' : 'Full replay report';
});
const corrections = computed(() => {
  if (!props.savedAttempt) return [];
  const { battle: saved, goal } = props.savedAttempt;
  const current = props.battle;
  const status = (b: BattleRecord) => {
    const met = completion(b, goal);
    return met == null ? 'Unscored' : met ? 'Met' : 'Missed';
  };
  const values = [
    ['Attempt', status(saved), status(current)],
    ['Damage', number(saved.damage), full.value ? number(current.damage) : '—'],
    ['Assist', number(saved.assist), full.value ? number(current.assist) : '—'],
  ];
  if (goal.kind !== 'damage' && goal.kind !== 'assist') {
    const labels = { opening: 'Time alive', accuracy: 'Hits / shots', penetration: 'Pens / hits' };
    values.push([labels[goal.kind], attemptLabel(saved, goal), full.value ? attemptLabel(current, goal) : '—']);
  }
  return values.filter(([, before, after]) => before !== after);
});
watch(
  () => props.battle,
  async (b, _, cleanup) => {
    let stale = false;
    cleanup(() => {
      stale = true;
    });
    report.value = null;
    error.value = '';
    archived.value = null;
    void window.api
      .getSavedBattleDebrief(b.arenaId)
      .then((saved) => {
        if (!stale) archived.value = saved;
      })
      .catch(() => {});
    if (!eligible.value) return;
    try {
      const result = await window.api.getLocalBattleDebrief(b.arenaId);
      if (!stale) report.value = result;
    } catch (e) {
      if (!stale) error.value = String(e);
    }
  },
  { immediate: true },
);
const lines = computed(() => {
  const b = props.battle;
  if (pending.value) return [];
  const core = [
    ['Damage', number(b.damage)],
    ['Assist', number(b.assist)],
    ['Frags', b.kills],
    ['Spotted', b.spotted],
    ['WN8', b.wn8 ?? '—'],
    ['WN8 + assist', b.wnx ?? '—'],
  ];
  return full.value
    ? core.concat([
        ['Time alive', b.lifeTime <= b.duration ? duration(b.lifeTime) : '—'],
        ['Duration', duration(b.duration)],
        ['Outcome', b.survived ? 'Survived' : 'Destroyed'],
        ['Shots / hits / pens', `${b.shots} / ${b.hits} / ${b.pens}`],
        ['Blocked', number(b.damageBlocked)],
        ['Received', number(b.damageReceived)],
        ['XP', number(b.xp)],
        ['Net credits', signed(b.netCredits)],
        ['Repairs', number(b.repairCost)],
      ])
    : core;
});
</script>
<template>
  <PanelDialog :title="battle.tankName + ' · ' + normalizeMapName(battle.mapName)" @close="$emit('close')">
    <div class="spread">
      <b class="uppercase" :class="battle.result"
        >{{ pending ? 'Pending' : battle.result }}
        {{ battle.markOfMastery ? ' · ' + masteryLabel(battle.markOfMastery) : '' }}</b
      >
      <span>Played {{ date.format(battle.playedAt) }} · {{ clock.format(battle.playedAt) }}</span>
    </div>
    <p class="note mt-1">
      {{
        battle.bonusType === 1
          ? 'Random battle'
          : battle.bonusType == null
            ? 'Unknown mode'
            : battle.battleType || 'Other mode'
      }}
      ·
      {{ source }}
      <span v-if="battle.updatedAt"> · Updated {{ date.format(battle.updatedAt) }} · {{ clock.format(battle.updatedAt) }}</span>
    </p>
    <p v-if="(battle.vehicleCount ?? 1) > 1" class="note mt-1">
      Totals across {{ battle.vehicleCount }} vehicles. Excluded from Random Battle ratings and training.
    </p>
    <section v-if="corrections.length" class="my-4">
      <h4 class="eyebrow mb-2">Report updated since this drill</h4>
      <table class="data-table">
        <thead><tr><th>Metric</th><th>Saved attempt</th><th>Latest report</th></tr></thead>
        <tbody>
          <tr v-for="[label, saved, current] in corrections" :key="label">
            <th scope="row">{{ label }}</th>
            <td>{{ saved }}</td>
            <td>{{ current }}</td>
          </tr>
        </tbody>
      </table>
      <p class="note mt-2">The completed drill keeps its original score.</p>
    </section>
    <div v-if="eligible && battle.lifeTime > 0 && battle.lifeTime <= battle.duration" class="my-4">
      <div class="spread">
        <b>{{ duration(battle.lifeTime) }} alive</b>
        <span>{{ duration(battle.duration) }} battle</span>
      </div>
      <div class="bg-sub h-2 my-2">
        <div class="h-full bg-gold" :style="{width: battle.lifeTime / battle.duration * 100 + '%'}" />
      </div>
      <p class="note">Recorded durations only. Shot times and positions are unavailable.</p>
      <p v-if="!battle.survived && battle.lifeTime < 120" class="mt-2">Replay check · Before your first shot, could you reverse into cover?</p>
    </div>
    <dl v-if="lines.length" class="grid grid-cols-3 gap-3 my-4">
      <div
        v-for="[key, value] of lines"
        :key="key"
        class="border-t border-line pt-1"
        :title="key === 'WN8 + assist' ? assistedRating : undefined"
      >
        <dt class="note">{{ key }}</dt>
        <dd class="font-bold">{{ value }}</dd>
      </div>
    </dl>
    <div v-if="eligible" class="border-t border-line pt-4">
      <h4 class="eyebrow mb-2">Local coach</h4>
      <p v-if="error" class="negative">{{ error }}</p>
      <template v-else-if="report">
        <p>{{ report.summary }}</p>
        <ul class="mt-2 space-y-1">
          <li v-for="line in report.wentWell" :key="line" class="positive">{{ line }}</li>
          <li v-for="line in report.wentWrong" :key="line" class="dim">{{ line }}</li>
          <li v-for="line in report.tips" :key="line" class="text-gold">{{ line }}</li>
        </ul>
      </template>
      <p v-else>Reading the report…</p>
    </div>
    <details v-if="archived" class="mt-4 border-t border-line pt-3">
      <summary class="cursor-pointer text-gold">
        Saved debrief · {{ date.format(archived.generatedAt) }} · {{ archived.model }}
      </summary>
      <p class="mt-2">{{ archived.summary }}</p>
      <ul class="list-disc ml-5">
        <li v-for="line of [...archived.wentWell, ...archived.wentWrong, ...archived.tips]" :key="line">
          {{ line }}
        </li>
      </ul>
    </details>
    <router-link v-if="battle.tankId" :to="'/tanks/' + battle.tankId" @click="$emit('close')" class="btn mt-4"
      >View {{ battle.tankName }} →</router-link
    >
  </PanelDialog>
</template>
