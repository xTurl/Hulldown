import { provide, shallowRef, watch, type InjectionKey, type ShallowRef } from 'vue';
import type { BattleIcons } from '../../shared/types/battle-map';

export const battleIcons: InjectionKey<ShallowRef<BattleIcons>> = Symbol('battle-icons');

export function provideBattleIcons(key: () => string) {
  const icons = shallowRef<BattleIcons>({});
  provide(battleIcons, icons);
  watch(key, async (tank, _, invalidate) => {
    icons.value = {};
    let current = true;
    invalidate(() => { current = false; });
    if (!window.api.getBattleIcons || !/^[a-z]+-[a-zA-Z0-9_-]+$/.test(tank)) return;
    const result = await window.api.getBattleIcons(tank).catch(() => ({}));
    if (current) icons.value = result;
  }, { immediate: true });
  return icons;
}
