<script setup lang="ts">
import type { FormSignal } from '../../shared/types/insights';
import { number, signed } from '../utils/format';
import { tr } from '../i18n';
defineProps<{ signals: FormSignal[] }>();
const labels = {
  early: 'Destroyed before 2:00', penetration: 'Penetration rate', damage: 'Avg damage',
  combined: 'Average damage plus assistance', trades: 'Average HP balance in two-way duels',
};
function value(s: FormSignal, n: number, count: number) {
  if (s.kind === 'early') return tr('{0} of {1}', n, count);
  const amount = s.kind === 'trades' ? signed(n) : number(n) + (s.kind === 'penetration' ? '%' : '');
  return tr('{0} over {1} battles', amount, count);
}
</script>
<template>
  <details v-if="signals.length" class="form-check">
    <summary>{{ $t('Session observation') }} · {{ signals[0].name }} · {{ $t(labels[signals[0].kind]) }}
      <b>{{ value(signals[0], signals[0].recent, signals[0].ids.length) }}</b> · {{ $t('Compare') }} ({{ signals.length }})
    </summary>
    <p v-for="s in signals" :key="JSON.stringify([s.key, s.mode, s.kind])">
      <b>{{ s.name }} · {{ $t(s.mode || 'Random') }} · {{ $t(labels[s.kind]) }}</b>
      {{ $t('Recent {0} · earlier {1}', value(s, s.recent, s.ids.length), value(s, s.previous, s.earlier)) }}
    </p>
    <p class="note">{{ $t('Only eligible full reports from this session, in the same tank and mode. Up to 12 recent reports versus up to 12 earlier ones. This does not explain the cause.') }}</p>
    <p v-if="signals.some(s => s.kind === 'trades')" class="note">{{ $t('HP dealt minus HP lost per battle, counting only opponents who damaged you and took damage from you. Shot order is unknown.') }}</p>
  </details>
</template>
<style scoped>
.form-check { padding: .7rem 1rem; border: 1px solid var(--line); border-radius: 8px; }
summary { color: var(--gold); cursor: pointer; }
p { margin-top: .55rem; }
</style>
