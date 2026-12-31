<script setup lang="ts">
import { computed, onDeactivated, ref } from 'vue';
import { useWgAccount } from '../stores/wgAccount';
import { clock, date, number } from '../utils/format';
import { tr } from '../i18n';
import Icon from './Icon.vue';
import PanelDialog from './PanelDialog.vue';

const wg = useWgAccount();
const view = ref<'Garage' | 'Personal reserves'>();
const search = ref('');
function close() { view.value = undefined; search.value = ''; }
onDeactivated(close);
const resources = { credits: 'Credits', gold: 'Gold', bonds: 'Bonds', freeXp: 'Free XP' };
const garage = computed(() => wg.data?.garage?.map(t => t.name || '#' + t.id)
  .filter(name => name.toLowerCase().includes(search.value.trim().toLowerCase())).sort((a,b) => a.localeCompare(b)));
const reserves = computed(() => wg.data?.reserves?.filter(r => r.state === 'ACTIVE' || r.count > 0)
  .sort((a,b) => Number(b.state === 'ACTIVE') - Number(a.state === 'ACTIVE') || b.count - a.count));
const total = computed(() => reserves.value?.reduce((sum, r) => sum + r.count, 0));
const states = { ACTIVE: 'Active', INACTIVE: 'Inactive', USED: 'Used' };
</script>

<template>
  <section v-if="wg.data" class="wg-wallet">
    <div class="spread">
      <h3 class="eyebrow"><Icon name="coins" /> {{ $t('WG wallet') }}</h3>
      <div class="tools">
        <span class="note">{{ $t('Last sync') }} {{ date.format(wg.data.syncedAt) }} · {{ clock.format(wg.data.syncedAt) }}</span>
        <button class="action" :disabled="!!wg.busy" @click="wg.run('sync')">
          <Icon name="scan" /> {{ $t(wg.busy ? 'Syncing…' : 'Refresh') }}
        </button>
      </div>
    </div>
    <div class="figures">
      <div v-for="(label, key) in resources" :key="key">
        <span class="metric-label">{{ $t(label) }}</span>
        <b>{{ wg.data[key] == null ? '—' : number(wg.data[key]) }}</b>
      </div>
      <button class="action" :disabled="!garage" @click="view = 'Garage'">
        <Icon name="tanks" />{{ $t('Garage') }} · {{ wg.data.garage?.length ?? '—' }}<Icon name="chev" />
      </button>
      <button class="action" :disabled="!reserves" @click="view = 'Personal reserves'">
        <Icon name="trends" />{{ $t('Personal reserves') }} · {{ total ?? '—' }}<Icon name="chev" />
      </button>
    </div>
    <div class="spread">
      <p class="note">{{ wg.data.premiumUntil && wg.data.premiumUntil > wg.data.syncedAt
        ? $t('Premium until {0}', date.format(wg.data.premiumUntil)) : $t('No active premium reported') }}</p>
      <router-link class="action" to="/settings?section=wg">{{ $t('Wargaming account') }} <Icon name="next" /></router-link>
    </div>
    <p v-if="wg.message" class="negative" role="status">{{ $t(wg.message) }}</p>
    <p v-if="!garage || !reserves" class="note">{{ $t('WG did not return all details. Missing values are shown as a dash.') }}</p>
    <PanelDialog v-if="view" :title="$t(view)" @close="close">
      <template v-if="view === 'Garage'">
        <input v-model="search" class="field w-full" type="search" :placeholder="$t('Search tanks')" :aria-label="$t('Search tanks')" />
        <p v-if="!garage?.length" class="note mt-3">{{ $t('No matching vehicles.') }}</p>
        <ul class="garage"><li v-for="(name, index) in garage" :key="index">{{ name }}</li></ul>
      </template>
      <template v-else>
        <p v-if="!reserves?.length" class="note">{{ $t('No personal reserves reported.') }}</p>
        <div v-for="item in reserves" :key="item.id" class="reserve">
          <div>
            <strong>{{ item.label || tr('Personal reserve #{0}', item.id) }}</strong>
            <p class="note" :class="{ positive: item.state === 'ACTIVE' }">
              {{ $t(states[item.state]) }}<template v-if="item.expires"> · {{ $t('Expires') }} {{ date.format(item.expires) }} {{ clock.format(item.expires) }}</template>
            </p>
          </div>
          <b>×{{ number(item.count) }}</b>
        </div>
      </template>
    </PanelDialog>
  </section>
  <div v-else-if="wg.message && wg.state.issue !== 'unavailable'" class="spread mb-3">
    <span class="note">{{ $t(wg.message) }}</span>
    <router-link class="action" to="/settings?section=wg">{{ $t('Wargaming account') }}</router-link>
  </div>
</template>

<style scoped>
.wg-wallet { border-block: 1px solid var(--line); padding-block: 4px; margin-bottom: 18px }
.figures { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)) auto auto; align-items: center; gap: 12px; margin-block: 8px }
.figures b { display: block; font: 800 clamp(22px,2vw,32px)/1.2 var(--display); overflow-wrap: anywhere }
.figures button { background: var(--card); border: 1px solid var(--line); min-height: 46px; justify-content: center; color: var(--gold); white-space: normal }
.figures button:hover { background: var(--card-hover) }
.garage { columns: 2 185px; margin-top: 16px }
.garage li { padding-block: 6px; border-bottom: 1px solid var(--line); break-inside: avoid }
.reserve { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 12px; padding-block: 12px; border-bottom: 1px solid var(--line) }
.reserve b { color: var(--gold); font: 800 24px var(--display) }
@media (max-width: 1120px) {
  .figures { grid-template-columns: repeat(4, minmax(0, 1fr)) }
  .figures button { grid-column: span 2 }
}
@media (max-width: 620px) {
  .figures { grid-template-columns: repeat(2, minmax(0, 1fr)) }
}
</style>
