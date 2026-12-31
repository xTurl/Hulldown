<script setup lang="ts">
import { onDeactivated, ref } from 'vue';
import { useWgAccount } from '../stores/wgAccount';
import Icon from './Icon.vue';
import PanelDialog from './PanelDialog.vue';

const wg = useWgAccount();
const open = ref(false);
onDeactivated(() => { open.value = false; });

const features = [
  { icon: 'coins', title: 'WG wallet', to: '/economy?tab=overview',
    description: 'Check credits, gold, bonds, Free XP and the Premium status reported by WG.' },
  { icon: 'trends', title: 'Credit balance history', to: '/economy?tab=balance',
    description: 'Compare balance changes with battle earnings. Recording is optional.' },
  { icon: 'coach', title: 'Purchase planner', to: '/economy?tab=goals',
    description: 'Estimate battles and play time from your WG balance.' },
  { icon: 'monitor', title: 'Monitor', to: '/monitor',
    description: 'Track active personal reserves and progress toward your pinned credit goal during a session.' },
  { icon: 'tanks', title: 'Garage', to: '/economy?tab=overview&panel=garage', needs: 'garage',
    description: 'Compare 30-day net earnings and average profit per battle for your vehicles.' },
  { icon: 'calendar', title: 'Personal reserves', to: '/economy?tab=overview&panel=reserves', needs: 'reserves',
    description: 'Check active and available reserves. For credit reserves, see which tanks earn the most per hour.' },
  { icon: 'session', title: 'In garage only', to: '/tanks?owned=1', needs: 'garage',
    description: 'View statistics for just the tanks you currently own.' },
] as const;
</script>

<template>
  <button class="btn discover" aria-haspopup="dialog" @click="open = true">
    <Icon name="compass" />{{ $t('Discover') }}
  </button>
  <PanelDialog v-if="open && wg.data" :title="$t('Features with a linked WG account')" @close="open = false">
    <nav class="features" :aria-label="$t('Features with a linked WG account')">
      <template v-for="feature in features" :key="feature.to">
        <router-link v-if="!('needs' in feature) || wg.data[feature.needs]" :to="feature.to" @click="open = false">
          <Icon :name="feature.icon" />
          <span>
            <strong>{{ $t(feature.title) }}</strong>
            <span class="note">{{ $t(feature.description) }}</span>
          </span>
          <Icon name="chev" />
        </router-link>
      </template>
    </nav>
  </PanelDialog>
</template>

<style scoped>
.discover svg, .features svg { color: var(--gold) }
.features a { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 14px; padding: 14px 6px; min-height: 44px }
.features a + a { border-top: 1px solid var(--line) }
.features a:hover, .features a:focus-visible { background: var(--gold-bg); color: var(--gold) }
.features .note { display: block; margin-top: 3px; line-height: 1.45 }
</style>
