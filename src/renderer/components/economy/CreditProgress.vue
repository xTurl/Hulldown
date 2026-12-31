<script setup lang="ts">
import { computed } from 'vue';
import { fixed, number } from '../../utils/format';
const props = defineProps<{ balance: number; target: number; name: string; compact?: boolean }>();
const remaining = computed(() => Math.max(0, props.target - props.balance));
const progress = computed(() => Math.min(1, Math.max(0, props.balance / props.target)));
const percentage = computed(() => fixed(remaining.value ? Math.min(99.9, progress.value * 100) : 100, 1) + '%');
</script>
<template>
  <div class="credit-progress" :class="{ compact, reached: !remaining }">
    <strong>{{ name }}</strong>
    <span class="amount">{{ number(balance) }} / {{ number(target) }}</span>
    <progress :value="progress" max="1" :aria-label="name" :aria-valuetext="percentage" />
    <b>{{ percentage }}</b>
    <span class="remaining">{{ remaining ? $t('{0} credits left', number(remaining)) : $t('Goal reached') }}</span>
  </div>
</template>
<style scoped>
.credit-progress {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px 14px;
  --fill: var(--gold);
}
.reached { --fill: var(--good) }
strong { font: 800 24px/1.2 var(--display); overflow-wrap: anywhere }
.amount, .remaining { color: var(--muted); font-size: 13px; overflow-wrap: anywhere }
.remaining { grid-column: 1 / -1 }
progress { appearance: none; height: 10px; width: 100%; border: 0 }
progress::-webkit-progress-bar { background: var(--line); border-radius: 2px }
progress::-webkit-progress-value { background: var(--fill); border-radius: 2px }
b, .reached .remaining { color: var(--fill) }
.compact { grid-template-columns: minmax(90px, auto) auto minmax(110px, 1fr) auto auto; width: 100% }
.compact strong { font-size: clamp(18px, 1.45vw, 26px); max-width: 24vw; text-overflow: ellipsis; overflow: hidden; white-space: nowrap }
.compact .remaining { grid-column: auto }
.compact span { font-size: clamp(14px, 1.1vw, 20px) }
@media (max-width: 1000px) {
  .compact { grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px }
  .compact strong { max-width: none }
  .compact .remaining { grid-column: 1 / -1 }
}
@media (max-width: 540px) {
  .credit-progress strong, .amount { grid-column: 1 / -1 }
}
</style>
