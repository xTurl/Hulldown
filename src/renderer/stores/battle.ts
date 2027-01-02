import { defineStore } from 'pinia';
import { shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import type { BattleRecord, SessionQuery } from '../../shared/types';
import type { Goal } from '../../shared/types/drill';
import type { BattleView } from '../utils/battleStatus';
import { useConfigStore } from './config';

interface Selection {
  battle: BattleRecord;
  savedAttempt?: { battle: BattleRecord; goal: Goal };
  region: string;
  log?: SessionQuery;
}

// Pass the row in memory so the first paint preserves the session's counter
// context. Only the stable SQLite row ID goes into navigation history.
export const useBattleStore = defineStore('battle', () => {
  const router = useRouter();
  const config = useConfigStore();
  const selection = shallowRef<Selection>();
  function openBattle(battle: BattleRecord, view: BattleView = 'coach', savedAttempt?: Selection['savedAttempt'], log?: SessionQuery) {
    const owner = config.config;
    if (!owner || battle.accountId !== owner.accountId) return;
    selection.value = { battle, savedAttempt, log, region: owner.region };
    void router.push({ name: 'battle', params: { id: battle.id }, query: view === 'stats' ? { view } : {} });
  }
  return { selection, openBattle };
});
