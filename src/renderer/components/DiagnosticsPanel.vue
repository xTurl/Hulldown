<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import type { Area, DiagnosticCommand, DiagnosticStatus } from '../../shared/diagnostics';
import { tr, locale } from '../i18n';
import PanelDialog from './PanelDialog.vue';

const names: Record<Area, string> = {
  all: 'All areas',
  startup: 'Startup',
  data: 'Database and ratings',
  scan: 'Replay scan',
  recovery: 'Battle recovery',
  network: 'Online services',
  ui: 'Interface',
  map: 'Replay map',
  training: 'Training',
};
const state = ref<DiagnosticStatus>();
const area = ref<Area>('all');
const next = ref(false);
const busy = ref(false);
const preview = ref('');
const confirmation = ref<'off' | 'clear'>();
const feedback = ref('');
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval>;

async function send(command: DiagnosticCommand) {
  if (busy.value) return;
  busy.value = true;
  confirmation.value = undefined;
  if (command.action !== 'status') feedback.value = '';
  try {
    const result = await window.api.diagnostics(command);
    if (!state.value) {
      area.value = result.area;
      next.value = result.next;
    }
    state.value = result;
    if (result.report) preview.value = result.report;
    if (result.export)
      feedback.value =
        result.export === 'saved'
          ? 'Report saved'
          : result.export === 'cancel'
            ? 'Save cancelled'
            : 'Could not save the report. Choose another folder.';
    if (command.action === 'clear' && !result.failure) feedback.value = 'Diagnostic history cleared';
    if (command.action === 'stop') next.value = false;
  } catch {
    feedback.value = 'Could not access diagnostics.';
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  void send({ action: 'status' });
  timer = setInterval(() => {
    now.value = Date.now();
    if (!preview.value && !confirmation.value) void send({ action: 'status' });
  }, 3000);
});
onUnmounted(() => clearInterval(timer));
</script>
<template>
  <section id="diagnostics">
    <h3 class="section-title">{{ $t('Diagnostics') }}</h3>
    <p class="note mt-2">
      {{
        $t(
          'Local events only, for up to 7 days. No player names, paths, keys or recordings. Nothing is sent automatically.',
        )
      }}
    </p>
    <template v-if="state">
      <div class="tools mt-4">
        <b :class="state.failure ? 'negative' : state.enabled ? 'positive' : 'text-muted'">
          {{
            state.failure
              ? $t('Storage error. Export from memory now.') + ' ' + state.failure
              : !state.enabled
                ? $t('Logging off')
                : state.written
                  ? $t('Saving locally')
                  : $t('Waiting for first write')
          }}
        </b>
        <span v-if="state.written" class="note">{{ new Date(state.written).toLocaleTimeString(locale) }}</span>
        <button
          class="action"
          :disabled="busy"
          @click="state.enabled ? (confirmation = 'off') : send({ action: 'on' })"
        >
          {{ state.enabled ? $t('Turn off logging') : $t('Enable logging') }}
        </button>
      </div>
      <template v-if="state.enabled">
        <div class="tools my-4">
          <button class="btn primary" :disabled="busy" @click="send({ action: 'export' })">
            {{ $t('Save diagnostic report') }}
          </button>
          <button class="btn" :disabled="busy" @click="send({ action: 'preview' })">{{ $t('Preview TXT') }}</button>
          <button class="action" :disabled="busy" @click="confirmation = 'clear'">{{ $t('Clear log') }}</button>
        </div>
        <p class="note">
          {{
            $t(
              'Use Mark problem in the player menu or press Ctrl+Shift+M in an open report. Check the TXT before sharing it.',
            )
          }}
        </p>
        <div class="detail">
          <h4 class="section-title">{{ $t('Detailed logging') }}</h4>
          <div class="tools my-3" v-if="state.until > now">
            <span
              >{{ $t(names[state.area]) }} · {{ $t('Until') }}
              {{ new Date(state.until).toLocaleTimeString(locale) }}</span
            >
            <button class="btn" :disabled="busy" @click="send({ action: 'stop' })">
              {{ $t('Stop detailed logging') }}
            </button>
          </div>
          <div v-else class="tools my-3">
            <select v-model="area" :aria-label="$t('Diagnostic area')">
              <option v-for="(label, value) in names" :key="value" :value="value">{{ $t(label) }}</option>
            </select>
            <button class="btn" :disabled="busy" @click="send({ action: 'verbose', area, next })">
              {{ $t('Enable detailed logs for 15 minutes') }}
            </button>
          </div>
          <label v-if="state.until <= now" class="tools"
            ><input type="checkbox" v-model="next" />{{
              $t('Also record the first 15 minutes after the next launch')
            }}</label
          >
          <p v-if="state.next" class="note">
            {{ $t('Detailed logging will also run on next launch.') }}
            <button v-if="state.until <= now" class="action" @click="send({ action: 'stop' })">
              {{ $t('Cancel') }}
            </button>
          </p>
        </div>
      </template>
    </template>
    <p role="status" class="mt-2">{{ tr(feedback) }}</p>
    <PanelDialog v-if="preview" :title="$t('Preview TXT')" @close="preview = ''">
      <pre tabindex="0">{{ preview }}</pre>
      <button class="btn primary mt-3" :disabled="busy" @click="send({ action: 'export' })">
        {{ $t('Save diagnostic report') }}
      </button>
      <p role="status">{{ tr(feedback) }}</p>
    </PanelDialog>
    <PanelDialog
      v-if="confirmation"
      :title="confirmation === 'off' ? $t('Turn off logging') : $t('Clear log')"
      @close="confirmation = undefined"
    >
      <p>
        {{
          $t('This deletes all saved events and problem markers on this device. Existing TXT exports are unaffected.')
        }}
      </p>
      <div class="tools mt-4">
        <button class="btn" @click="confirmation = undefined">{{ $t('Cancel') }}</button>
        <button class="btn danger" @click="send({ action: confirmation })">{{ $t('Delete events') }}</button>
      </div>
    </PanelDialog>
  </section>
</template>
<style scoped>
.tools {
  flex-wrap: wrap;
}
.detail {
  margin-top: 20px;
  border-top: 1px solid var(--line);
  padding-top: 18px;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 54vh;
  overflow-y: auto;
  font-size: 13px;
}
</style>
