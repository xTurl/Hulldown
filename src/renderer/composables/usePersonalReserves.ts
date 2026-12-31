import { shallowRef, watch } from 'vue';
import { useWgAccount } from '../stores/wgAccount';
import { personalReserves } from '../utils/wallet';
import { DAY } from '../../shared/utils/time';

export function usePersonalReserves() {
  const wg = useWgAccount();
  const reserves = shallowRef<ReturnType<typeof personalReserves>>();
  watch(() => wg.data, (snapshot, _, cleanup) => {
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      const now = Date.now();
      reserves.value = snapshot && personalReserves(snapshot, now);
      const next = reserves.value?.reduce((at, r) => Math.min(at, r.expires ?? Infinity), Infinity);
      if (next && Number.isFinite(next)) timer = setTimeout(update, Math.min(next - now, DAY));
    }
    update();
    cleanup(() => clearTimeout(timer));
  }, { immediate: true, flush: 'sync' });
  return reserves;
}
