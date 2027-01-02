<script setup lang="ts">
import TankLabel from './TankLabel.vue';
import { mapLabel, tr } from '../i18n';
import { dateFormatter, clock, number } from '../utils/format';
import { computed, ref, shallowRef, watch } from 'vue';
import type { BattleRecord } from '../../shared/types';
import { attemptLabel, type Drill } from '../utils/drill';
import Icon from './Icon.vue';

const props = defineProps<{ drill: Drill; compact?: boolean; highlight?: number | null }>();
defineEmits<{ open: [battle: BattleRecord]; focus: [id: number | null] }>();
const shortDate = dateFormatter({ day: 'numeric', month: 'short' });
const ids = computed(() => props.drill.insight?.evidenceIds ?? props.drill.evidence.map((b) => b.id));
const offset = ref(0);
const rows = shallowRef<BattleRecord[]>([]);
const busy = ref(false);
const failed = ref(false);
const retry = ref(0);
const size = 3;
watch(
  () => ids.value.join(','),
  () => {
    offset.value = 0;
  },
);
watch(
  [ids, offset, retry],
  async ([keys, start], _, cleanup) => {
    let stale = false;
    cleanup(() => {
      stale = true;
    });
    failed.value = false;
    busy.value = false;
    const page = keys.slice(start, start + size);
    const local = props.drill.evidence;
    if (page.every((id, i) => local[i]?.id === id)) {
      rows.value = local.slice(0, page.length);
      return;
    }
    busy.value = true;
    try {
      const results = await window.api.getEvidence(page);
      if (!stale) {
        rows.value = results;
        failed.value = results.length !== page.length;
      }
    } catch {
      if (!stale) failed.value = true;
    } finally {
      if (!stale) busy.value = false;
    }
  },
  { immediate: true },
);
function metric(b: BattleRecord) {
  const g = props.drill.goal;
  if (g.kind === 'opening') return attemptLabel(b, g) + tr(' alive');
  if (g.kind === 'damage' || g.kind === 'assist')
    return number(b[g.kind]) + tr(g.kind === 'damage' ? ' dmg' : ' assist');
  return g.kind === 'accuracy' ? b.hits + '/' + b.shots + tr(' hits') : b.pens + '/' + b.hits + tr(' pens');
}
</script>
<template>
  <div v-if="ids.length" class="examples" :class="{ compact }">
    <div class="spread">
      <h3 class="section-title">{{ $t('Battles to review') }}</h3>
      <div v-if="ids.length > size" class="tools">
        <button class="action" :aria-label="$t('Previous examples')" :disabled="!offset || busy" @click="offset -= size">
          <Icon name="chev" class="rotate-180" />
        </button>
        <span class="note">{{ offset + 1 }}–{{ Math.min(offset + size, ids.length) }} {{ $t('of') }} {{ ids.length }}</span>
        <button
          class="action"
          :aria-label="$t('Next examples')"
          :disabled="offset + size >= ids.length || busy"
          @click="offset += size"
        >
          <Icon name="chev" />
        </button>
      </div>
    </div>
    <p v-if="failed" class="negative">
      {{ $t('Examples unavailable.') }} <button class="action" @click="retry++">{{ $t('Retry') }}</button>
    </p>
    <button
      v-else
      v-for="b in rows"
      :key="b.id"
      :disabled="busy"
      class="example"
      :class="{ related: highlight === b.id }"
      @click="$emit('open', b)"
      @mouseenter="$emit('focus', b.id)"
      @mouseleave="$emit('focus', null)"
      @focus="$emit('focus', b.id)"
      @blur="$emit('focus', null)"
    >
      <span class="note">{{ shortDate.format(b.playedAt) }} · {{ clock.format(b.playedAt) }}</span>
      <b
        >{{ mapLabel(b.mapName) }}<small v-if="b.tankKey !== drill.goal.key"> · <TankLabel :image-key="b.tankKey" :tank-id="b.tankId" :tier="b.tankTier" :name="b.tankName" /></small></b
      >
      <b class="uppercase text-xs" :class="b.result">{{ $t(b.result) }}</b>
      <b>{{ metric(b) }}</b
      ><Icon name="chev" />
    </button>
  </div>
</template>
<style scoped>
.examples {
  container-type: inline-size;
}
.tools {
  gap: 4px;
}
.action {
  width: 44px;
  height: 44px;
}
.example {
  width: 100%;
  display: grid;
  grid-template-columns: 114px minmax(0, 1fr) 74px 108px 18px;
  text-align: left;
  align-items: center;
  gap: 8px;
  min-height: 46px;
  border-bottom: 1px solid var(--line);
  overflow-wrap: anywhere;
}
.example:hover,
.example.related {
  background: var(--gold-bg);
}
.example b:nth-child(4) {
  text-align: right;
}
.example b:nth-child(3) {
  white-space: nowrap;
}
@container (max-width: 470px) {
  .example {
    grid-template-columns: 1fr auto 18px;
    gap: 2px 6px;
    padding-block: 6px;
  }
  .example span {
    grid-row: 2;
  }
  .example b:nth-child(4) {
    grid-row: 2;
    grid-column: 2;
  }
  .example svg {
    grid-column: 3;
    grid-row: 1 / 3;
  }
}
</style>
