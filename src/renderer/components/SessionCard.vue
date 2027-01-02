<script setup lang="ts">
import Icon from './Icon.vue';
import { computed } from 'vue';
import type { SessionQuery, SessionReview } from '../../shared/types';
import { COACH_PERIODS } from '../../shared/utils/periods';
import { getWn8Color } from '../../shared/utils/wn8';
import { getWnxColor } from '../../shared/utils/wnx';
import { fixed, number, wnxDescription } from '../utils/format';
import LastBattleChange from './LastBattleChange.vue';

const props = defineProps<{ review: SessionReview; filters?: SessionQuery; monitor?: boolean }>();
const stats = computed(() => (props.filters?.reportsOnly ? props.review.reports : props.review.combined));
const change = computed(() => props.review.lastChange);
const labQuery = computed(() => {
  const f = props.filters;
  if (!f || f.mapName || f.day || f.sessionStart || f.fromMs || !COACH_PERIODS.some(period => period === f.period)) return;
  return { tab: 'lab', period: f.period, tank: f.tankKey, scope: f.tankKey ? 'tank' : 'all' };
});
</script>
<template>
  <dl
    class="figures"
    :class="{ monitor, changes: change }"
    aria-live="polite"
    :aria-label="$t('Results and change after the latest battle')"
  >
    <div :title="$t('Calculated on totals for vehicles with known expected values.')">
      <dt>
        WN8
        <span v-if="monitor || stats.rated !== review.count">{{ stats.rated }}/{{ review.count }}</span>
        <router-link
          v-if="labQuery && review.reports.rated"
          class="lab"
          :to="{ path: '/coach', query: labQuery }"
          :aria-label="$t('Simulate {0} · Full reports used in this period · {1}', 'WN8', review.reports.rated)"
          :title="$t('Simulate {0} · Full reports used in this period · {1}', 'WN8', review.reports.rated)"
          >Lab<template v-if="review.reports.rated !== stats.rated"> · {{ review.reports.rated }}</template> <Icon name="next" class="size-4" /></router-link
        >
      </dt>
      <dd>
        <strong :class="{ rating: stats.wn8 != null }" :style="{ '--rating': getWn8Color(stats.wn8 ?? 0) }">
          <small v-if="stats.wn8 != null && !filters?.reportsOnly && review.wn8Estimated"
            :title="$t('This WN8 includes results estimated from counters.')">≈</small>{{ stats.wn8 == null ? '—' : number(stats.wn8) }}
        </strong>
        <LastBattleChange :value="change?.wn8" />
      </dd>
    </div>
    <div :title="$t(wnxDescription)">
      <dt>
        WNX
        <span v-if="monitor || stats.wnxRated !== review.count">{{ stats.wnxRated }}/{{ review.count }}</span>
        <span v-if="stats.wnxFallback">*</span>
        <router-link
          v-if="labQuery && review.reports.wnxRated"
          class="lab"
          :to="{ path: '/coach', query: { ...labQuery, rating: 'WNX' } }"
          :aria-label="$t('Simulate {0} · Full reports used in this period · {1}', 'WNX', review.reports.wnxRated)"
          :title="$t('Simulate {0} · Full reports used in this period · {1}', 'WNX', review.reports.wnxRated)"
          >Lab<template v-if="review.reports.wnxRated !== stats.wnxRated"> · {{ review.reports.wnxRated }}</template> <Icon name="next" class="size-4" /></router-link>
      </dt>
      <dd>
        <strong :class="{ rating: stats.wnx != null }" :style="{ '--rating': getWnxColor(stats.wnx ?? 0) }">
          <small v-if="stats.wnx != null && !filters?.reportsOnly && review.wnxEstimated"
            :title="$t('This WNX includes results estimated from counters.')">≈</small>{{ stats.wnx == null ? '—' : number(stats.wnx) }}
        </strong>
        <LastBattleChange :value="change?.wnx" />
      </dd>
    </div>
    <div>
      <dt>{{ review.count === 1 ? $t('Damage') : $t('Avg. damage') }} <span v-if="stats.battles !== review.count">{{ stats.battles }}/{{ review.count }}</span></dt>
      <dd>{{ stats.battles ? number(stats.avgDamage) : '—' }}<LastBattleChange :value="change?.damage" /></dd>
    </div>
    <div>
      <dt>{{ review.count === 1 ? $t('Assist') : $t('Avg. assist') }} <span v-if="stats.battles !== review.count">{{ stats.battles }}/{{ review.count }}</span></dt>
      <dd>{{ stats.battles ? number(stats.avgAssist) : '—' }}<LastBattleChange :value="change?.assist" /></dd>
    </div>
    <div v-if="!monitor && review.count === 1">
      <dt>{{ $t('Frags') }}</dt>
      <dd>{{ number(stats.totalFrags) }}</dd>
    </div>
    <div v-else>
      <dt>{{ $t('Win rate') }} <span v-if="stats.battles !== review.count">{{ stats.battles }}/{{ review.count }}</span></dt>
      <dd>
        <span class="rate">
          <span v-if="!monitor && stats.battles" class="ring" aria-hidden="true"
            :style="{ '--wins': stats.winRate + '%', '--decided': (stats.wins + stats.losses) / stats.battles * 100 + '%' }" />
          {{ stats.battles ? fixed(stats.winRate, stats.winRate === 100 ? 0 : 1) + '%' : '—' }}
        </span>
        <span class="balance"
          ><b class="win">{{ stats.wins }} {{ $t('W ·') }}</b> <b class="loss">{{ stats.losses }} {{ $t('L') }}</b>{{ stats.draws ? ' · ' + stats.draws + $t(' D') : '' }}</span
        >
      </dd>
    </div>
  </dl>
</template>
<style scoped>
.figures {
  --delta-size: clamp(14px, 1.18vw, 21px);
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  border-block: 1px solid var(--control);
  padding-block: clamp(10px, 1.65vh, 23px);
}
.figures div {
  position: relative;
  padding-inline: clamp(8px, 1.2vw, 22px);
}
.figures:not(.monitor) {
  --delta-size: clamp(12px, 0.96vw, 15px);
  border: 0;
  padding: 0;
  grid-template-columns: 1fr 1.13fr 1.32fr 1.05fr 1.5fr;
}
.figures:not(.monitor) dd {
  margin-top: 3px;
  gap: 0 .2em;
  font-size: clamp(34px, 3.4vw, 58px);
  letter-spacing: -.015em;
  line-height: 1;
}
.figures:not(.monitor) dt {
  align-content: end;
  letter-spacing: .045em;
  font-size: clamp(11px, .87vw, 14px);
  line-height: 1.4;
}
.changes dd {
  flex-direction: column;
}
.figures.changes:not(.monitor) dd {
  gap: 5px;
}
.figures:not(.monitor) div {
  min-width: 0;
  display: grid;
  grid-template-rows: subgrid;
  grid-row: span 2;
}
.figures:not(.monitor) strong:has(small) { font-size: .85em; }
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
  flex-wrap: wrap;
  gap: 0 .55em;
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
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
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
  letter-spacing: 0;
}
.rate { display: inline-flex; align-items: center; gap: .16em; }
.ring {
  display: inline-block;
  width: .68em;
  aspect-ratio: 1;
  background: conic-gradient(var(--good) var(--wins), var(--bad) var(--wins) var(--decided), var(--muted) var(--decided));
  border-radius: 50%;
  mask: radial-gradient(circle closest-side, transparent 61%, #000 65%);
}
.monitor {
  --delta-size: clamp(18px, min(2vw, 3.5vh), 32px);
  padding-block: clamp(10px, 2.65vh, 50px);
}
.monitor dt {
  font-size: clamp(14px, 1.18vw, 22px);
}
.monitor dd {
  font-size: min(6vw, 12vh, 106px);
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
@media (max-width: 1210px) {
  .figures:not(.monitor) div:not(:first-child) { padding-left: 1vw; }
  .figures:not(.monitor) div:not(:last-child) { padding-right: .55vw; }
}
@media (max-width: 1050px) {
  .monitor dt { font-size: 13px; letter-spacing: .04em; }
}
@media (max-height: 740px) {
  .figures:not(.monitor) dd { font-size: clamp(30px, 3vw, 44px); }
}
@media (max-width: 760px) {
  .figures, .figures:not(.monitor) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    row-gap: 0;
  }
  .figures div:nth-child(odd) {
    padding-left: 0;
    border-left: 0;
  }
  .figures div:last-child { grid-column: span 2; }
  .figures div:nth-child(n+3) { margin-top: 12px; }
}
</style>
