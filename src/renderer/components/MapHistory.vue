<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import type { MapHistory, MapVisit, TimedPoint } from '../../shared/types/battle-map';
import { sectorOf } from '../../shared/utils/firing-position';
import { TANK_TYPE_LABELS } from '../utils/tankDisplay';
import { date, clock, replayTime, number } from '../utils/format';
import { mapLabel } from '../i18n';
import PanelDialog from './PanelDialog.vue';
import ReplayField from './ReplayField.vue';

const props = defineProps<{ name: string; days: number }>();
defineEmits<{ close: [] }>();
const data = shallowRef<MapHistory>();
const failed = ref(false);
const layers = { opening: 'Position at 1:30', loss: 'First HP loss', support: 'Loss of support', shots: 'Damaging shots' };
const layer = ref<keyof typeof layers>('opening');
const side = ref(0), type = ref(''), mode = ref(''), outcome = ref('');
const selected = ref('');
const visits = computed(() => data.value?.visits ?? []);
const types = computed(() => [...new Set(visits.value.map(v => v.type))]);
const modes = computed(() => [...new Set(visits.value.map(v => v.mode))]);
const sample = computed(() => visits.value.filter(v => (!type.value || type.value === v.type) &&
  (!side.value || side.value === v.side) && v.mode === mode.value && (!outcome.value || outcome.value === v.result)));
function points(v: MapVisit): (TimedPoint & { lost?: number; dealt?: number })[] {
  const values = v[layer.value];
  return Array.isArray(values) ? values : values ? [values] : [];
}
const markers = computed(() => sample.value.flatMap(v => points(v).map(point => ({ v, point, cell: sectorOf(point) }))));
const sectors = computed(() => [...Map.groupBy(markers.value, m => m.cell)].map(([key, entries]) => ({
  key, battles: new Set(entries.map(e => e.v.id)).size, dealt: entries.reduce((sum, e) => sum + (e.point.dealt ?? 0), 0),
})).sort((a, b) => b.battles - a.battles || b.dealt - a.dealt || a.key.localeCompare(b.key)));
const shown = computed(() => markers.value.filter(m => !selected.value || m.cell === selected.value));
const coverage = computed(() => new Set(markers.value.map(m => m.v.id)).size);
const old = computed(() => sample.value.filter(v => v.older).length);
watch([layer, type, side, outcome, mode], () => { selected.value = ''; });
function choose(key: string) { selected.value = key === selected.value ? '' : key; }
function pick(event: MouseEvent) {
  const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
  const key = sectorOf({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
  choose(sectors.value.some(s => s.key === key) ? key : '');
}
onMounted(async () => {
  try {
    data.value = await window.api.getMapHistory(props.name, props.days);
    mode.value = modes.value[0] ?? '';
  } catch { failed.value = true; }
});
</script>

<template>
  <PanelDialog wide :title="mapLabel(name) + ' · ' + $t('Position history')" @close="$emit('close')">
    <p v-if="failed" role="alert">{{ $t('Could not read the selected recordings.') }}</p>
    <p v-else-if="!data" role="status">{{ $t('Checking recordings on this map…') }}</p>
    <template v-else>
      <p class="note mb-3">{{ $t('Verified routes · {0} of {1} reports checked, newest 30 at most.', visits.length, data.checked) }}</p>
      <p v-if="!visits.length">{{ $t('No matching route. Check the replay folder and installed map files.') }}</p>
      <template v-else>
        <div class="tools mb-3">
          <button v-for="(label, key) in layers" :key="key" class="btn" :aria-pressed="layer === key" @click="layer = key">{{ $t(label) }}</button>
        </div>
        <div class="tools mb-3">
          <select v-if="modes.length > 1" v-model="mode" class="field" :aria-label="$t('Battle type')">
            <option v-for="m in modes" :key="m" :value="m">{{ $t(m) }}</option>
          </select>
          <select v-model="side" class="field" :aria-label="$t('Spawn side')">
            <option :value="0">{{ $t('Both sides') }}</option>
            <option v-for="s in [1,2]" :key="s" :value="s">{{ $t('Spawn side') }} {{ s }}</option>
          </select>
          <select v-model="type" class="field" :aria-label="$t('Vehicle class')">
            <option value="">{{ $t('All classes') }}</option>
            <option v-for="t in types" :key="t" :value="t">{{ $t(TANK_TYPE_LABELS[t] || 'Unknown') }}</option>
          </select>
          <select v-model="outcome" class="field" :aria-label="$t('Result')">
            <option value="">{{ $t('All results') }}</option>
            <option v-for="r in ['win', 'loss', 'draw']" :key="r" :value="r">{{ $t(r) }}</option>
          </select>
        </div>
        <div class="history">
          <div>
            <p class="note mb-2"><span v-if="layer === 'opening'">□ {{ $t('Start') }} · </span>
              <span v-for="r in ['win','loss','draw']" :key="r" class="mr-3"><b :class="r">●</b> {{ $t(r) }}</span>
              {{ $t('Select a sector to see the battles.') }}</p>
            <ReplayField :background="data.background" :label="$t(layers[layer])" :origin="{x:0,y:0}" :scale="1" :max-scale="1" clickable @pick="pick">
              <g v-for="v in sample" :key="v.id" :class="v.result" pointer-events="none">
                <template v-if="layer === 'opening'">
                  <polyline v-for="(part,i) in v.route" :key="i" :points="part.map(p => p.x * 500 + ',' + p.y * 500).join(' ')"
                    fill="none" stroke="currentColor" stroke-width="2.5" opacity=".8" />
                  <rect :x="v.start.x*500-4" :y="v.start.y*500-4" width="8" height="8" fill="white" stroke="#151a20" />
                </template>
              </g>
              <g v-for="({point,v,cell},i) in markers" :key="i" :class="v.result" :opacity="!selected || selected === cell ? 1 : .22">
                <circle :cx="point.x*500" :cy="point.y*500" r="6" fill="currentColor" stroke="#101720" stroke-width="2">
                  <title>{{ v.tank }} · {{ cell }} · {{ replayTime(point.time) }} · {{ $t(v.result) }}</title>
                </circle>
              </g>
            </ReplayField>
            <p v-if="old" class="note mt-2">{{ $t('Different or unknown game build · {0}. The current map may have changed.', old) }}</p>
          </div>
          <div>
            <h4 class="eyebrow">{{ $t('Battles with a marker') }} · {{ coverage }} / {{ sample.length }}</h4>
            <p class="note my-2">{{ $t(layer === 'shots' ? 'Only verified damaging shots. A frequent sector is not necessarily a better position.'
              : layer === 'support' ? 'One detected separation per battle at most. Distance alone does not establish whether allies could help.'
              : layer === 'loss' ? 'Only the first confirmed HP loss with a known position.' : 'Routes cover the first 90 seconds. Squares show starting positions.') }}</p>
            <div class="tools sectors">
              <button v-for="s in sectors" :key="s.key" class="btn" :aria-pressed="selected === s.key" @click="choose(s.key)">
                {{ s.key }} · {{ s.battles }} {{ $noun(s.battles, 'battle') }}<template v-if="s.dealt"> · {{ number(s.dealt) }} HP</template>
              </button>
            </div>
            <div class="events">
              <router-link v-for="({ v, point, cell }, i) in shown" :key="i" :to="'/battle/' + v.id" @click="$emit('close')">
                <b>{{ cell }} · {{ replayTime(point.time) }} · {{ v.tank }}</b>
                <span v-if="point.lost || point.dealt"> {{ point.lost ? '−' : '+' }}{{ number(point.lost || point.dealt || 0) }} HP</span>
                <small class="block dim">{{ date.format(v.playedAt) }} {{ clock.format(v.playedAt) }} · {{ $t('Spawn side') }} {{ v.side }} · {{ $t(v.result) }}</small>
              </router-link>
            </div>
          </div>
        </div>
      </template>
    </template>
  </PanelDialog>
</template>
<style scoped>
.history { display: grid; grid-template-columns: minmax(0, 1.18fr) minmax(0, 1fr); gap: 20px; }
.win { color: #43deba; }
.loss { color: #ff875c; }
.draw { color: #d3cbff; }
.note b { text-shadow: 0 0 2px #121822; }
.sectors { max-height: 150px; overflow: auto; }
.events { max-height: 340px; overflow: auto; margin-top: 12px; }
.events a { display: block; padding: 8px; border-top: 1px solid var(--line); }
.events a:hover { background: var(--sub); }
@media (max-width: 760px) { .history { grid-template-columns: 1fr; } }
</style>
