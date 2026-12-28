<script setup lang="ts">
import { language } from '../i18n';
</script>
<template>
  <label class="tools">
    <span class="note">{{ $t('Language') }}</span>
    <select v-model="language" class="field">
      <option value="en" lang="en">English</option>
      <option value="pl" lang="pl">Polski</option>
    </select>
  </label>
</template>
