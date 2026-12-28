import { defineStore } from 'pinia';
import type { PlayerInfo } from '../../shared/types';
import { useWgResource } from '../composables/useWgResource';

export const usePlayerStore = defineStore('player', () => {
  const { data: playerInfo, load: fetchPlayerInfo, loading, error, reset } = useWgResource<PlayerInfo | null>(
    () => null, force => window.api.getPlayerInfo(force), 'player:info', 'Failed to load player data',
  );
  return { playerInfo, loading, error, fetchPlayerInfo, reset };
});
