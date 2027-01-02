<script setup lang="ts">
import TankLabel from './TankLabel.vue';
import { mapLabel } from '../i18n';
import { computed, watch } from 'vue';
import { isReport } from '../../shared/utils/training';
import { uiEvent } from '../diagnostics';
import type { BattleRecord } from '../../shared/types';
import { useScanStore } from '../stores/scan';
import { battleCoachHint, hasBattleCoach, isCoachBattle } from '../utils/battleStatus';
import { clock, date } from '../utils/format';
import Icon from './Icon.vue';
import PanelDialog from './PanelDialog.vue';

const props = defineProps<{ battle: BattleRecord | null }>();
defineEmits<{ close: []; open: [battle: BattleRecord] }>();
const scan = useScanStore();
const ready = computed(() => props.battle && hasBattleCoach(props.battle));
const initialScan = scan.lastScan;
watch(ready, () => {
  const battle = props.battle;
  void uiEvent('dialog', 'ok', {
    modal: 'coach-help', version: scan.battlesVersion,
    full: battle ? isReport(battle) : undefined, match: ready.value ?? undefined,
  });
}, { immediate: true });
</script>

<template>
  <PanelDialog :title="$t('When does the coach work?')" @close="$emit('close')">
    <div class="coach-availability space-y-4">
      <div v-if="battle" aria-live="polite">
        <h4 class="font-bold">
          <TankLabel :image-key="battle.tankKey" :tank-id="battle.tankId" :tier="battle.tankTier" :name="battle.tankName" /> · {{ mapLabel(battle.mapName) }} · {{ date.format(battle.playedAt) }} {{ clock.format(battle.playedAt) }}
        </h4>
        <p v-if="ready">{{ $t('The full report is here. Coach can now review this battle.') }}</p>
        <p v-else>{{ $t(battleCoachHint(battle, scan.lastScan || Date.now())) }}</p>
      </div>
      <p v-else>
        {{ $t('The coach reviews single-vehicle Random Battles with a full result from a replay or the garage.') }}
        {{ $t('Tank counters alone are not enough.') }}
      </p>
      <button v-if="battle && ready" class="btn primary" @click="$emit('open', battle)">
        <Icon name="coach" /> {{ $t('Coach') }}
      </button>
      <template v-else-if="!battle || isCoachBattle(battle)">
        <div>
          <h4 class="font-bold">{{ $t('Do I have to stay until the end?') }}</h4>
          <p>{{ $t('No. Record all replays in WoT. Staying until the end gives the game a chance to save the full result in the replay.') }}</p>
        </div>
        <div>
          <h4 class="font-bold">{{ $t('What if I returned to the garage early?') }}</h4>
          <p>{{ $t('After the battle ends, try opening its result from notifications in the WoT garage. Session totals alone cannot unlock Coach. Wait for a scan or start one here.') }}</p>
          <p class="note mt-1">{{ $t('Still no report? Check the account, region and replay folder. If WoT did not save a readable result for this battle, Coach will stay unavailable.') }}</p>
        </div>
        <button class="btn" :disabled="scan.scanning" @click="scan.scan(false, true)">
          <Icon name="scan" /> {{ scan.scanning ? $t('Scanning…') : $t('Scan replays') }}
        </button>
        <p v-if="scan.error" class="negative" role="alert">{{ $t(scan.error) }}</p>
        <p v-else-if="scan.lastScan !== initialScan" class="note" role="status">
          {{ battle ? $t('Scan complete. This battle still has no full report.') : $t('Scan complete. Check the battle log for updated reports.') }}
        </p>
      </template>
    </div>
  </PanelDialog>
</template>
