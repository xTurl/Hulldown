<script setup lang="ts">
import { computed } from 'vue';
import type { SessionQuery, SessionReview } from '../../shared/types';
import { getWn8Color } from '../../shared/utils/wn8';
import { number } from '../utils/format';
import LastBattleChange from './LastBattleChange.vue';

const props = defineProps<{ review: SessionReview; filters?: SessionQuery; monitor?: boolean }>();
const stats = computed(() => (props.filters?.reportsOnly ? props.review.reports : props.review.combined));
const change = computed(() => props.review.lastChange);
const labQuery = computed(() => {
  const f = props.filters;
  if (!f || f.mapName || f.day || f.sessionStart || f.fromMs || !['last', 7, 30].includes(f.period)) return;
  return { tab: 'lab', period: f.period, tank: f.tankKey, scope: f.tankKey ? 'tank' : 'all' };
});
</script>
<template>
  <dl
    class="figures"
    :class="{ monitor }"
    aria-live="polite"
    aria-label="Results and change after the latest battle"
  >
    <div title="Calculated on totals for vehicles with known expected values.">
      <dt>
        WN8
        <span>{{ stats.rated }} rated{{ review.expectedAt === null ? ' · No XVM' : '' }}</span>
        <router-link
          v-if="labQuery && review.reports.rated"
          class="lab"
          :to="{ path: '/coach', query: labQuery }"
          aria-label="Simulate WN8 for full reports in this period"
          title="Simulate WN8 for full reports in this period"
          >Lab →</router-link
        >
      </dt>
      <dd>
        <strong :class="{ rating: stats.wn8 != null }" :style="{ '--rating': getWn8Color(stats.wn8 ?? 0) }">
          {{ stats.wn8 == null ? '—' : number(stats.wn8) }}
        </strong>
        <LastBattleChange :value="change?.wn8" />
      </dd>
    </div>
    <div>
      <dt>{{ review.count === 1 ? 'Damage' : 'Avg. damage' }}</dt>
      <dd>{{ stats.battles ? number(stats.avgDamage) : '—' }}<LastBattleChange :value="change?.damage" /></dd>
    </div>
    <div>
      <dt>{{ review.count === 1 ? 'Assist' : 'Avg. assist' }}</dt>
      <dd>{{ stats.battles ? number(stats.avgAssist) : '—' }}<LastBattleChange :value="change?.assist" /></dd>
    </div>
    <div>
      <dt>Win rate</dt>
      <dd>
        {{ stats.battles ? stats.winRate.toFixed(stats.winRate === 100 ? 0 : 1) + '%' : '—' }}
        <span class="balance"
          >{{ stats.wins }} W · {{ stats.losses }} L{{ stats.draws ? ' · ' + stats.draws + ' D' : '' }}</span
        >
      </dd>
    </div>
  </dl>
</template>
<style scoped>
.figures {
  --delta-size: clamp(14px, 1.18vw, 21px);
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-block: 1px solid var(--control);
  padding-block: clamp(10px, 1.65vh, 23px);
}
.figures div {
  position: relative;
  padding-inline: clamp(12px, 1.9vw, 32px);
}
.figures div:first-child {
  padding-left: 0;
}
.figures div:last-child {
  padding-right: 0;
}
.figures div + div {
  border-left: 1px solid var(--line);
}
dt {
  display: flex;
  gap: 0.75em;
  font-size: clamp(12px, 0.92vw, 16px);
  color: var(--muted);
  font-weight: bold;
  letter-spacing: 0.095em;
  text-transform: uppercase;
  align-items: baseline;
}
dt span,
.lab {
  text-transform: none;
  letter-spacing: 0;
}
dt span {
  font-weight: 400;
}
.lab {
  color: var(--gold);
}
.lab::after {
  content: '';
  position: absolute;
  inset: 0;
}
.lab:hover {
  text-decoration: underline;
}
dd {
  font: 800 clamp(36px, 3.65vw, 65px)/1.1 var(--display);
  display: flex;
  gap: 0.2em;
  align-items: baseline;
  flex-wrap: wrap;
  margin-top: 0.08em;
}
strong {
  font: inherit;
}
.balance {
  font:
    700 var(--delta-size)/1.3 Open,
    sans-serif;
  color: var(--muted);
}
.monitor {
  --delta-size: clamp(18px, min(2vw, 3.5vh), 32px);
  padding-block: clamp(10px, 2.65vh, 50px);
}
.monitor dt {
  font-size: clamp(14px, 1.18vw, 22px);
}
.monitor dd {
  font-size: min(7.5vw, 12vh, 116px);
  flex-direction: column;
  gap: 0.07em;
}
@media (max-height: 650px) {
  .figures {
    padding-block: 6px;
  }
  .monitor dd {
    font-size: min(6.6vw, 10.4vh);
  }
}
@media (max-width: 860px) {
  .figures {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    row-gap: 12px;
  }
  .figures div:nth-child(3) {
    padding-left: 0;
    border-left: 0;
  }
  dt {
    flex-wrap: wrap;
  }
}
</style>
