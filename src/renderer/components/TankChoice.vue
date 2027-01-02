<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import type { ReplayTankStat } from '../../shared/types';
import { DAY } from '../../shared/utils/time';
import { goals, tankChoices, type Aim } from '../utils/tankChoice';
import { useWgAccount } from '../stores/wgAccount';
import { number, fixed } from '../utils/format';
import PanelDialog from './PanelDialog.vue';
import TankLabel from './TankLabel.vue';
const wg = useWgAccount();
const aim = ref<Aim>('credits');
const rows = shallowRef<ReplayTankStat[]>();
const visible = ref(false), failed = ref(false);
const choices = computed(() => tankChoices(rows.value ?? [], aim.value, wg.garage));
let version = 0;
async function show() {
  const request = ++version;
  visible.value = true;
  rows.value = undefined;
  failed.value = false;
  try {
    const result = await window.api.getTankRecentStats(30 * DAY);
    if (request === version) rows.value = result;
  } catch { if (request === version) failed.value = true; }
}
</script>
<template>
  <button class="btn" @click="show">{{ $t('What should I play?') }}</button>
  <PanelDialog v-if="visible" :title="$t('What should I play?')" @close="visible = false">
    <div class="tools mb-3">
      <button v-for="(label, key) in goals" :key="key" class="btn" :aria-pressed="aim === key" @click="aim = key">{{ $t(label) }}</button>
    </div>
    <p class="note">{{ $t('Last 30 days · At least 5 full Random Battle reports per tank. Past results do not guarantee the next result.') }}</p>
    <p class="note">{{ $t(wg.garage ? 'In garage only' : 'Garage status unknown. Showing tanks from your reports.') }}</p>
    <p v-if="aim === 'marks'" class="note mt-2">{{ $t('Sorted by recorded marks, then combined average. The reports do not give a percentage or distance to the next mark.') }}</p>
    <p v-if="failed" role="alert">{{ $t('Could not load vehicle suggestions.') }}</p>
    <p v-else-if="!rows" role="status">{{ $t('Loading results…') }}</p>
    <p v-else-if="!choices.length" class="mt-4">{{ $t('No tank meets the criteria for this goal.') }}</p>
    <article v-for="{ tank, score, label, a, b } in choices" :key="tank.tankKey" class="border-t border-line mt-4 pt-3">
      <div class="spread">
        <b><TankLabel :image-key="tank.tankKey" :name="tank.tankName" :tier="tank.practice?.tier" /></b>
        <b class="text-gold">{{ aim === 'stable' || aim === 'practice' ? fixed(Math.abs(score) * 100, 1) + '%' : aim === 'marks' ? 'MoE · ' + score : number(score) }}</b>
      </div>
      <p class="my-2">{{ $t(label, number(a), number(b)) }}</p>
      <p v-if="aim === 'practice'">{{ $t('Most frequent recurring issue · {0} of {1} eligible reports', a, b) }}</p>
      <router-link class="action" :to="{ path: '/', query: { period: 30, tank: tank.tankKey, reports: '1' } }" @click="visible = false">{{ $t('Reports for this tank') }} · {{ tank.battles }}</router-link>
    </article>
  </PanelDialog>
</template>
