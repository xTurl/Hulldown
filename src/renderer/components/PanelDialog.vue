<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import Icon from './Icon.vue';
defineProps<{ title: string; focusAction?: boolean; hideAside?: boolean; replay?: boolean }>();
defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
defineExpose({ scrollToTop: () => dialog.value?.scrollTo(0, 0) });
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(() => dialog.value?.close());
</script>
<template>
  <dialog ref="dialog" :aria-label="title" :class="{ wide: replay || ($slots.aside && !hideAside), replay }" @cancel.prevent="$emit('close')" @click.self="$emit('close')">
    <article>
      <header>
        <h3 class="section-title">{{ title }}</h3>
        <slot name="tools" />
        <button class="action" :autofocus="!focusAction" :aria-label="$t('Close')" @click="$emit('close')"><Icon name="close" /></button>
      </header>
      <div v-if="$slots.aside" :class="{ columns: !hideAside }">
        <div><slot /></div>
        <aside v-show="!hideAside"><slot name="aside" /></aside>
      </div>
      <slot v-else />
    </article>
  </dialog>
</template>
<style scoped>
dialog {
  margin: auto;
  width: min(560px, 92vw);
  max-height: 90vh;
  background: var(--card);
  border: 1px solid var(--control);
  border-radius: 8px;
  color: var(--fg);
}
dialog::backdrop {
  background: #02070bcb;
}
dialog.wide { width: min(1090px, 94vw); }
/* Keep report tabs at the same coordinates while the recording loads. */
dialog.report { margin-top: max(5vh, 50vh - 480px); scrollbar-gutter: stable; }
dialog.replay:not(.timeline) article > div:not(.columns) { max-width: 740px; margin-inline: auto; }
.columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; align-items: start; }
@media (min-width: 951px) and (min-height: 1060px) {
  aside { position: sticky; top: 80px; }
}
@media (max-width: 950px) {
  dialog.wide { width: min(610px, 94vw); }
  .columns { grid-template-columns: minmax(0, 1fr); gap: 16px; }
}
article {
  padding: 0 24px 24px;
}
header {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--card);
  padding-block: 14px;
  position: sticky;
  top: 0;
  z-index: 3;
  border-bottom: 1px solid var(--line);
  margin-bottom: 16px;
  flex-wrap: wrap;
}
header h3 { margin-right: auto; overflow-wrap: anywhere; flex: 1 1 0; }
dialog:not(.wide) header :slotted(.tabs) { order: 1; width: 100%; }
@media (max-width: 950px) {
  header :slotted(.tabs) { order: 1; width: 100%; }
}
header button {
  min-width: 44px;
  min-height: 44px;
}
</style>
