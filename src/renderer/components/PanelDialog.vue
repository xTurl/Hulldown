<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import Icon from './Icon.vue';
defineProps<{ title: string; focusAction?: boolean; wide?: boolean }>();
defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(() => dialog.value?.close());
</script>
<template>
  <dialog ref="dialog" :class="{ 'has-actions': $slots.actions, wide }" :aria-label="title" @cancel.prevent="$emit('close')" @click.self="$emit('close')">
    <article>
      <header>
        <h3 class="section-title">{{ title }}</h3>
        <button class="action" :autofocus="!focusAction" :aria-label="$t('Close')" @click="$emit('close')"><Icon name="close" /></button>
      </header>
      <slot />
    </article>
    <footer v-if="$slots.actions"><slot name="actions" /></footer>
  </dialog>
</template>
<style scoped>
dialog {
  margin: auto;
  width: min(560px, 92vw);
  max-height: 90vh;
  background: var(--card);
  border: 1px solid var(--control);
  border-radius: var(--radius);
  box-shadow: 0 20px 70px #0005;
  color: var(--fg);
}
dialog.wide { width: min(1050px, 94vw); }
dialog::backdrop {
  background: #080a0fb8;
  backdrop-filter: blur(5px);
}
article {
  padding: 0 24px 24px;
}
dialog.has-actions[open] {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.has-actions article {
  overflow-y: auto;
  padding-bottom: 16px;
}
footer {
  flex: none;
  border-top: 1px solid var(--line);
  padding: 14px 24px;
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
header .action { width: 44px; }
header h3 { margin-right: auto; overflow-wrap: anywhere; flex: 1 1 0; }
header button {
  min-width: 44px;
  min-height: 44px;
}
</style>
