<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { DetectedPlayer, ReplayFolderInfo } from '../../shared/types';

const props = defineProps<{ folder: ReplayFolderInfo; current?: DetectedPlayer }>();
const player = defineModel<DetectedPlayer | null>({ required: true });
const name = ref('');
const id = ref('');
const region = ref('EU');
const manual = ref(!props.current?.accountId);

watch(
  () => props.folder,
  ({ players, files, unsupported, lastOnly }) => {
    const current = props.current;
    const existing = players.find(p => p.accountId === current?.accountId && p.region === current.region);
    if (files === unsupported && !lastOnly && current) player.value = current;
    else if (players.length === 1) player.value = players[0];
    else player.value = existing ?? null;
  },
  { immediate: true },
);

watch([name, id, region, manual], () => {
  if (!manual.value) {
    player.value = props.current ?? null;
    return;
  }
  const accountId = Number(id.value);
  player.value = name.value.trim() && /^\d+$/.test(id.value) && Number.isSafeInteger(accountId) && accountId > 0
    ? { playerName: name.value.trim(), accountId, region: region.value }
    : null;
});
const selected = computed(() => props.folder.players.find(p =>
  p.accountId === player.value?.accountId && p.region === player.value.region));
</script>

<template>
  <div class="grid gap-2 min-w-0">
    <p v-if="folder.lastOnly" class="error-line" role="alert">
      {{ $t('Only the last battle is saved. In WoT, set replay recording to All battles and finish a new battle.') }}
    </p>
    <template v-else-if="folder.files === folder.unsupported">
      <p v-if="folder.unsupported" class="dim">{{ $t('This folder only contains replays from unsupported modes. Play a Random Battle with recording enabled or choose another folder.') }}</p>
      <p v-else class="dim">{{ $t('This folder has no replays. Pick another folder or finish a battle with recording enabled.') }}</p>
      <label v-if="current" class="tools">
        <input v-model="manual" type="checkbox" class="w-5 h-5 accent-gold" /> {{ $t('Enter a different player manually') }}
      </label>
      <template v-if="manual">
        <p class="note">{{ $t('Enter your details to start offline. Only verified replays will be imported.') }}</p>
        <div class="grid grid-cols-2 gap-2">
          <input v-model="name" class="field min-w-0" :aria-label="$t('Player name')" :placeholder="$t('Player name')" maxlength="64" />
          <select v-model="region" class="field" aria-label="Region">
            <option>EU</option><option>NA</option><option>ASIA</option>
          </select>
          <input v-model.trim="id" class="field col-span-2" :aria-label="$t('Account ID')" :placeholder="$t('Numeric account ID')" inputmode="numeric" />
        </div>
      </template>
      <p v-else-if="current" class="note">{{ $t('Saving will keep') }} {{ current.playerName }} · {{ current.region }} {{ $t('and the existing battle history.') }}</p>
    </template>
    <p v-else-if="!folder.players.length" class="error-line" role="alert">
      {{ folder.unverified ? $t('No verified player and region found. Check that the replays belong to your account.') :
        $t('No readable replays found. Check that the files are complete.') }}
    </p>
    <template v-else>
      <label v-if="folder.players.length > 1" class="grid gap-1">
        <span class="metric-label">{{ $t('Player and region') }}</span>
        <select v-model="player" class="field w-full min-w-0">
          <option :value="null" disabled>{{ $t('Choose your player') }}</option>
          <option v-for="p in folder.players" :key="p.region + p.accountId" :value="p">
            {{ p.playerName }} · {{ p.region }} · {{ p.accountId }} · {{ p.reports }} {{ $t('full,') }} {{ p.pending }} {{ $t('pending') }}
          </option>
        </select>
      </label>
      <b v-else class="text-xl break-all">{{ selected?.playerName }} · {{ selected?.region }}</b>
      <p v-if="selected" class="note">
        {{ $t('Account') }} {{ selected.accountId }} · {{ selected.reports }} {{ $noun(selected.reports, 'full report') }} · {{ selected.pending }} {{ $t('pending') }}
      </p>
      <p v-if="folder.errors || folder.unverified" class="note">
        {{ $t('Skipped') }} {{ folder.errors }} {{ $t('unreadable and') }} {{ folder.unverified }} {{ $t('unverified files.') }}
      </p>
    </template>
    <p v-if="player && current && (player.accountId !== current.accountId || player.region !== current.region)" class="text-gold">
      {{ $t('Saving will switch from') }} {{ current.playerName }} · {{ current.region }} {{ $t('to') }} {{ player.playerName }} · {{ player.region }}.
    </p>
  </div>
</template>
