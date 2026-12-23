<script setup lang="ts">
import { computed } from 'vue';
import type { BattleRecord } from '../../shared/types';
import { normalizeMapName } from '../../shared/utils/mapNames';
import { clock, date, duration, number } from '../utils/format';
import { isReport } from '../utils/drill';
import { useScanStore } from '../stores/scan';

const props = defineProps<{
  battle: BattleRecord;
  monitor?: boolean;
  single?: boolean;
  latest?: boolean;
}>();
defineEmits<{ open: [battle: BattleRecord]; reset: [] }>();
const scan = useScanStore();
const pending = computed(() => props.battle.result === 'incomplete');
const report = computed(() => isReport(props.battle));
const timing = computed(() => {
  const b = props.battle;
  if (!report.value) return '';
  if (b.survived) return b.duration > 0 ? 'Survived · Battle length ' + duration(b.duration) : 'Survived';
  if (b.lifeTime <= 0 || b.lifeTime > b.duration) return 'Destroyed · Time unavailable';
  return 'Destroyed at ' + duration(b.lifeTime) + ' of ' + duration(b.duration);
});
</script>
<template>
  <section class="spotlight" :class="{ monitor, single }">
    <div class="metric-label stamp">
      <span>{{ latest ? 'Latest' : 'Selected' }} · {{ clock.format(battle.playedAt) }}</span>
      <span class="truncate" :title="battle.tankName">{{ battle.tankName }}</span>
    </div>
    <h3 class="display">
      {{ normalizeMapName(battle.mapName) }}
      <span :class="battle.result">{{ pending ? 'Pending' : battle.result }}</span>
    </h3>
    <p v-if="pending" class="dim">Waiting for the report. If you left early, open the result in the garage.</p>
    <template v-else>
      <p class="life">{{ report ? timing : 'Counter estimate · Excluded from training' }}</p>
      <div
        v-if="single && report && battle.lifeTime > 0 && battle.lifeTime <= battle.duration"
        class="timeline"
        aria-hidden="true"
      >
        <span :style="{ width: (battle.lifeTime / battle.duration) * 100 + '%' }" />
      </div>
      <dl v-if="!single">
        <div>
          <dt>Damage</dt>
          <dd>{{ number(battle.damage) }}</dd>
        </div>
        <div>
          <dt>Assist</dt>
          <dd>{{ number(battle.assist) }}</dd>
        </div>
        <div>
          <dt>WN8</dt>
          <dd>{{ battle.wn8 == null ? '—' : number(battle.wn8) }}</dd>
        </div>
      </dl>
    </template>
    <div class="tools">
      <button class="btn" :title="date.format(battle.playedAt)" @click="$emit('open', battle)">
        {{ monitor ? 'Battle report' : 'Report' }} →
      </button>
      <button v-if="!latest" class="action" @click="$emit('reset')">Back to latest</button>
      <button v-else-if="pending && !scan.error" class="action" :disabled="scan.scanning" @click="scan.scan()">
        Retry scan
      </button>
      <small v-else-if="!monitor" class="dim"
        >{{ battle.source === 'report' ? 'Garage' : report ? 'Replay' : 'Counters' }} ·
        {{ date.format(battle.playedAt) }}</small
      >
      <slot />
    </div>
  </section>
</template>
<style scoped>
.spotlight {
  background: linear-gradient(110deg, var(--card), var(--card-hover));
  border-top: 3px solid var(--gold);
  padding: clamp(14px, 1.3vw, 22px);
  overflow-wrap: anywhere;
}
.stamp {
  display: flex;
  gap: 0.65em;
  align-items: center;
}
.stamp span:first-child {
  white-space: nowrap;
}
.stamp span + span {
  border-left: 1px solid var(--control);
  padding-left: 0.65em;
}
.display {
  margin-block: 0.3em 0.16em;
  font-size: clamp(29px, 2.7vw, 46px);
}
.display span {
  text-transform: capitalize;
}
.life {
  color: var(--muted);
  font-weight: bold;
  font-size: 1.04em;
}
dl {
  display: flex;
  gap: 8px;
  margin-block: 0.8em;
}
dl div {
  flex: 1;
}
dt {
  color: var(--muted);
  font-size: 0.84em;
}
dd {
  font-size: 1.2em;
  font-weight: bold;
}
.tools {
  gap: 10px;
  margin-top: 12px;
}
.timeline {
  height: 7px;
  background: var(--control);
  margin-block: 18px;
}
.timeline span {
  display: block;
  height: 100%;
  background: var(--gold);
}
.single .display {
  font-size: clamp(36px, 4vw, 70px);
}
.single .life {
  font-size: clamp(18px, 1.55vw, 28px);
}
.monitor {
  padding: 0;
  background: none;
  border: 0;
}
.monitor .metric-label {
  font-size: 0.88em;
}
.monitor .display {
  font-size: min(6.7vw, 11vh, 112px);
  letter-spacing: -0.035em;
  margin-block: 0.22em 0.14em;
}
.monitor .life {
  font: 800 min(3.2vw, 5.6vh, 52px)/1.15 var(--display);
}
.monitor dl {
  max-width: 23em;
  margin: clamp(8px, 1.65vh, 26px) 0;
}
.monitor .tools {
  gap: 16px;
}
.monitor .btn {
  font-size: max(14px, 0.87em);
  min-height: max(44px, 2.7em);
}
@media (max-height: 650px) {
  .spotlight:not(.monitor) {
    padding: 10px 12px;
  }
  .display {
    margin-block: 0.18em;
    font-size: 25px;
  }
  .tools {
    margin-top: 7px;
    gap: 5px;
  }
  dl {
    margin-block: 5px;
  }
  .monitor .display {
    font-size: min(5.8vw, 9vh);
  }
}
</style>
