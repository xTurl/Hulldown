<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import Icon from './Icon.vue';
defineProps<{ title: string; focusAction?: boolean }>();
defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(() => dialog.value?.close());
</script>
<template>
  <dialog ref="dialog" :aria-label="title" @cancel.prevent="$emit('close')" @click.self="$emit('close')">
    <article>
      <header>
        <h3 class="section-title">{{ title }}</h3>
        <button class="action" :autofocus="!focusAction" :aria-label="$t('Close')" @click="$emit('close')"><Icon name="close" /></button>
      </header>
      <slot />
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
header button {
  min-width: 44px;
  min-height: 44px;
}
</style>
