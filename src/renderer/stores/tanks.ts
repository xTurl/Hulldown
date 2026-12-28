import { defineStore } from 'pinia';
import type { Tank } from '../../shared/types';
import { useWgResource } from '../composables/useWgResource';

export const useTanksStore = defineStore('tanks', () => {
  const { data: tankList, load: fetchTankList, loading, error, reset } = useWgResource<Tank[]>(
    () => [], force => window.api.getTankList(force), 'tanks:list', 'Failed to load tank list',
  );
  return { tankList, loading, error, fetchTankList, reset };
});
