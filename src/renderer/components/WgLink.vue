<script setup lang="ts">
import { computed, onDeactivated, ref } from 'vue';
import PanelDialog from './PanelDialog.vue';
import { useWgAccount } from '../stores/wgAccount';
import { useConfigStore } from '../stores/config';
import { clock, date } from '../utils/format';

const wg = useWgAccount();
const needsRemoval = computed(() => wg.state.issue === 'storage' || wg.state.issue === 'removal');
const remember = ref(false);
const reviewing = ref(false);
onDeactivated(() => { reviewing.value = false; });
function connect() {
  reviewing.value = false;
  void wg.run(remember.value ? 'connectSaved' : 'connect');
  remember.value = false;
}
const player = useConfigStore();
</script>

<template>
  <div class="wg-link">
    <div class="spread">
      <h3 class="section-title">{{ $t('Wargaming account') }}</h3>
      <span class="note">{{ player.config?.username }} · {{ player.config?.region }}</span>
    </div>
    <p v-if="wg.message" :class="wg.state.revocation === 'unconfirmed' && !wg.state.issue ? 'text-gold' : 'negative'" role="alert">{{ $t(wg.message) }}</p>
    <p v-if="wg.state.issue === 'removal' && wg.state.revocation !== 'confirmed'" class="negative" role="alert">
      {{ $t('End the application session in Wargaming Account Management now.') }}
    </p>
    <p v-if="wg.state.revocation === 'confirmed' && !wg.state.issue" class="positive" role="status">
      {{ $t('Account disconnected. Wargaming confirmed that the token is no longer valid.') }}
    </p>
    <p v-if="wg.busy === 'disconnect'" class="note" role="status">{{ $t('Disconnecting and checking access with Wargaming…') }}</p>
    <div v-else-if="wg.busy === 'connect' || wg.busy === 'connectSaved'" class="spread" role="status">
      <span>{{ $t('Complete sign-in in your browser and return here.') }}</span>
      <button class="btn" @click="wg.run('cancel')">{{ $t('Cancel') }}</button>
    </div>
    <template v-else-if="wg.state.linked">
      <p v-if="wg.data" class="positive">{{ $t('Connected') }} · {{ $t('Last sync') }} {{ date.format(wg.data.syncedAt) }} {{ clock.format(wg.data.syncedAt) }}</p>
      <p v-if="wg.state.temporary" class="note">{{ $t('Session only. Sign in again after closing Hulldown.') }}</p>
      <p v-if="wg.state.expiresAt" class="note">{{ $t('Session expires') }} · {{ date.format(wg.state.expiresAt) }} {{ clock.format(wg.state.expiresAt) }}</p>
      <p class="note">{{ $t('Disconnecting or switching players clears the connection. Saved goals and battle history stay on this device.') }}</p>
      <p class="note">{{ $t('After logout, Hulldown checks once whether WG still allows access to your credit balance. The result contains no balance.') }}</p>
      <div class="tools">
        <router-link class="btn primary" to="/economy?tab=overview">{{ $t('Open wallet') }}</router-link>
        <button class="btn" :disabled="!!wg.busy" @click="wg.run('sync')">{{ $t(wg.busy === 'sync' ? 'Syncing…' : 'Refresh') }}</button>
        <button class="action" @click="wg.run('disconnect')">{{ $t('Disconnect WG') }}</button>
      </div>
    </template>
    <template v-else-if="wg.state.issue !== 'unavailable'">
      <p class="note">{{ $t('Optional. Sign in on the Wargaming website to sync your wallet, garage and personal reserves every five minutes and after new reports. Hulldown never receives your password.') }}</p>
      <p class="note">{{ $t('Never share the return address from your browser. It may contain a private access token.') }}</p>
      <label v-if="!needsRemoval" class="tools cursor-pointer min-h-11">
        <input v-model="remember" type="checkbox" class="accent-gold w-5 h-5" :disabled="!!wg.busy" />
        {{ $t('Remember on this device for up to 7 days if secure storage is available') }}
      </label>
      <div class="tools">
        <button v-if="needsRemoval" class="btn" :disabled="!!wg.busy" @click="wg.run('disconnect')">{{ $t('Remove saved session') }}</button>
        <button v-else class="btn primary" :disabled="!!wg.busy" aria-haspopup="dialog" @click="reviewing = true">{{ $t('Connect Wargaming account') }}</button>
      </div>
      <PanelDialog v-if="reviewing" :title="$t('What can Hulldown access?')" @close="reviewing = false">
        <div class="permissions">
          <p>{{ $t('Wargaming asks you to grant broader access than Hulldown uses. You cannot select individual permissions on the WG screen.') }}</p>
          <div>
            <h4>{{ $t('What Hulldown reads') }}</h4>
            <p>{{ $t('Your account ID to verify the player, wallet balances, Premium expiry, garage and personal reserves.') }}</p>
          </div>
          <div>
            <h4>{{ $t('What Hulldown skips') }}</h4>
            <p>{{ $t('Hulldown does not request contacts, private clan data, mission progress or whether a phone is linked.') }}</p>
          </div>
          <p class="note">{{ $t('You sign in on the Wargaming website. You can disconnect in Settings at any time.') }}</p>
        </div>
        <template #actions>
          <div class="tools justify-end">
            <button class="btn" @click="reviewing = false">{{ $t('Cancel') }}</button>
            <button class="btn primary" :disabled="!!wg.busy" @click="connect">{{ $t('Continue to Wargaming') }}</button>
          </div>
        </template>
      </PanelDialog>
    </template>
  </div>
</template>
<style scoped>
.wg-link { display: grid; gap: 10px }
.permissions { display: grid; gap: 16px; line-height: 1.5 }
.permissions h4 { color: var(--gold); font-weight: 700; margin-bottom: 4px }
</style>
