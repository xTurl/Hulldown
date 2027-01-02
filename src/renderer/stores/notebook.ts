import { defineStore } from 'pinia';
import { computed, shallowRef, watch, type InjectionKey } from 'vue';
import type { BattleRecord } from '../../shared/types';
import { useConfigStore } from './config';

export interface Entry {
  id: number;
  playedAt: number;
  tankKey: string;
  tankName: string;
  mapName: string;
  favorite: boolean;
  note: string;
  flags: string[];
}

export const adviceEditor: InjectionKey<(text: string) => void> = Symbol('adviceEditor');
export function identifies(b: BattleRecord, entry: Entry) {
  return b.id === entry.id && b.playedAt === entry.playedAt && b.tankKey === entry.tankKey && b.mapName === entry.mapName;
}

export const useNotebook = defineStore('notebook', () => {
  const config = useConfigStore();
  const key = computed(() => config.config?.accountId ? 'hd-notebook:1:' + config.config.region + ':' + config.config.accountId : '');
  const entries = shallowRef<Entry[]>([]);
  const failed = shallowRef(false);
  watch(key, name => {
    entries.value = [];
    failed.value = false;
    if (!name) return;
    try {
      const items: Entry[] = JSON.parse(localStorage.getItem(name) ?? '[]');
      if (!Array.isArray(items) || !items.every(x => x && Number.isSafeInteger(x.id) && Number.isSafeInteger(x.playedAt)
        && typeof x.favorite === 'boolean' && Array.isArray(x.flags) && [x.note, x.tankKey, x.tankName, x.mapName, ...x.flags].every(s => typeof s === 'string'))) throw new Error();
      entries.value = items;
    } catch { failed.value = true; }
  }, { immediate: true, flush: 'sync' });

  function save(b: BattleRecord, favorite: boolean, note: string, flags: string[]) {
    const owner = config.config;
    if (failed.value || !key.value || owner?.accountId !== b.accountId) return false;
    const { id, playedAt, tankKey, tankName, mapName } = b;
    const next = entries.value.filter(x => !identifies(b, x));
    if (favorite || note.trim() || flags.length) next.unshift({ id, playedAt, tankKey, tankName, mapName, favorite,
      note: note.trim(), flags: [...flags] });
    try {
      localStorage.setItem(key.value, JSON.stringify(next));
      entries.value = next;
      return true;
    } catch { return false; }
  }
  return { entries, failed, save };
});
