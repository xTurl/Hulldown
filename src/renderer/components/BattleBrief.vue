<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import type { BattleDebrief, SessionReview } from '../../shared/types';
import { hasBattleCoach } from '../../shared/utils/training';
import { language, mapLabel } from '../i18n';
import { clock, number } from '../utils/format';
import { useBattleStore } from '../stores/battle';
import AdviceBasis from './AdviceBasis.vue';

const props = defineProps<{ review: SessionReview }>();
const store = useBattleStore();
const battle = computed(() => props.review.chart.findLast(hasBattleCoach));
const report = shallowRef<BattleDebrief>();
const suggestion = computed(() => report.value?.lesson?.next || (battle.value?.tankType === 'lightTank'
  ? 'Before lighting or tracking a target, check that an ally has a clear shot at it.'
  : 'Before firing, check your way back to cover.'));
watch([battle, language], async ([row, lang], _, cleanup) => {
  report.value = undefined;
  if (!row) return;
  let stale = false;
  cleanup(() => { stale = true; });
  try {
    const result = await window.api.getLocalBattleDebrief(row.arenaId, lang);
    if (!stale && result.rowId === row.id) report.value = result;
  } catch {
    // The full report remains accessible if the quick review fails.
  }
}, { immediate: true });
</script>

<template>
  <section v-if="battle && report" class="brief" aria-live="polite">
    <div>
      <button class="action" @click="store.openBattle(battle)">
        {{ $t('Latest full report') }} · {{ clock.format(battle.playedAt) }} · {{ battle.tankName }} · {{ mapLabel(battle.mapName) }}
      </button>
      <p v-if="review.chart.at(-1)?.id !== battle.id" class="note">{{ $t('Newer starts are missing full reports.') }}</p>
      <p>{{ report.lesson?.strength || report.lesson?.focus || $t('{0} damage · {1} assisted', number(battle.damage), number(battle.assist)) }}</p>
      <p v-if="report.comparison" class="dim">{{ report.comparison }}</p>
    </div>
    <div>
      <b class="eyebrow">{{ $t('Next battle') }} · {{ battle.tankName }}</b>
      <p>{{ $t(suggestion) }}</p>
      <AdviceBasis :battle="battle" :fact="report.summary" :observation="report.lesson?.focus || report.lesson?.strength || report.comparison" :hypothesis="$t(suggestion)" />
    </div>
  </section>
</template>

<style scoped>
.brief { background: var(--sub); padding: 12px 16px; border-left: 3px solid var(--gold); border-radius: 6px;
  margin-bottom: 10px; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 10px 24px; line-height: 1.4; }
.brief p { margin-top: 4px; }
.brief button { text-align: left; }
</style>
