import { inject, onBeforeUnmount, onMounted, provide, ref, shallowReactive, watch, type InjectionKey, type Ref } from 'vue';
import { thumbnailBatchSize, vehicleImageKey } from '../../shared/utils/vehicles';
import { useConfigStore } from '../stores/config';

export function useTankThumbnails(keys: () => (string | undefined)[]) {
  const config = useConfigStore();
  const images = ref<Record<string, string>>(Object.create(null));
  // Ignore sorting, paging through the same battles and invalid replay keys.
  const signature = () => [...new Set(keys().filter((key): key is string =>
    typeof key === 'string' && key.length <= 120 && vehicleImageKey.test(key.replace(':', '-'))))].sort().join(',');
  watch([signature, () => config.config?.replaysDir], async ([list, dir], [, previousDir], cleanup) => {
    let stale = false;
    cleanup(() => { stale = true; });
    if (dir !== previousDir) images.value = Object.create(null);
    const result: Record<string, string> = Object.create(null);
    const batch: string[] = [];
    for (const key of list ? list.split(',') : []) {
      if (images.value[key]) result[key] = images.value[key];
      else batch.push(key);
    }
    for (let i = 0; i < batch.length; i += thumbnailBatchSize) {
      const slice = batch.slice(i, i + thumbnailBatchSize);
      const normalized = slice.map(key => key.replace(':', '-'));
      const loaded: Record<string, string> = await window.api.getTankThumbnails(normalized).catch(() => ({}));
      if (stale) return;
      normalized.forEach((key, index) => {
        if (loaded[key]) result[slice[index]] = loaded[key];
      });
    }
    images.value = result;
  }, { immediate: true });
  return images;
}

type ModelKey = () => string | undefined;
const models: InjectionKey<{
  images: Ref<Record<string, string>>;
  observe: (el: Element, key: ModelKey) => () => void;
}> = Symbol('tank-thumbnails');

// Batch the visible rows across the log, strip and pickers. A long history
// can contain hundreds of different tanks, including many off-screen cards.
export function provideTankThumbnails() {
  const targets = new Map<Element, ModelKey>();
  const visible = shallowReactive(new Set<ModelKey>());
  const images = useTankThumbnails(() => Array.from(visible, key => key()));
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      const key = targets.get(target);
      if (!key) continue;
      if (isIntersecting) visible.add(key);
      else visible.delete(key);
    }
  });
  onBeforeUnmount(() => observer.disconnect());
  provide(models, {
    images,
    observe(el, key) {
      targets.set(el, key);
      observer.observe(el);
      return () => {
        observer.unobserve(el);
        targets.delete(el);
        visible.delete(key);
      };
    },
  });
}

export function useVisibleThumbnail(element: Ref<HTMLElement | undefined>, key: ModelKey) {
  const { images, observe } = inject(models)!;
  let stop: (() => void) | undefined;
  onMounted(() => { stop = observe(element.value!, key); });
  onBeforeUnmount(() => stop?.());
  return images;
}
