<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { BattleMap, MapPoint } from '../../shared/types/battle-map';
import { incomingContext, positionContext, sectorOf } from '../../shared/utils/firing-position';
import { contactsAt, playerAt, separatedContacts, supportAt, supportRadius } from '../../shared/utils/replay-positions';
import { balanceIn, flanks, type Flank } from '../../shared/utils/replay-flanks';
import { earlierPosition, replayTimeline, type ReplayEvent } from '../../shared/utils/replay-timeline';
import { duration, number } from '../utils/format';
import { contactLabels } from '../utils/contact-labels';
import { tr } from '../i18n';
import Icon from './Icon.vue';
import ReplayField from './ReplayField.vue';
import ReplayBalance from './ReplayBalance.vue';
import ReplayTactics from './ReplayTactics.vue';
import SupportHistory from './SupportHistory.vue';

const props = defineProps<{ map: BattleMap; visible: boolean }>();
const { map } = props;
const { route, incoming, shots } = map;
const { highlights, events, end, focus, review } = replayTimeline(map);
const supportEvent = highlights.find(e => e.support);
const flankEvent = highlights.find(e => e.flank);
const start = route[0][0].time;
const time = ref(focus.time);
const speed = ref(1);
const playing = ref(false);
const selected = ref<number | string>();
const pickedEvent = shallowRef<ReplayEvent | undefined>(focus);
const showAllies = ref(true);
const showFlanks = ref(true);
const selectedFlank = ref<Flank['name']>();
const hideManeuver = ref(false);
const slider = ref<HTMLInputElement>();
const returnTo = ref<number>();
const clock = (s: number) => s < 1 ? '0:00' : duration(Math.floor(s));
const percent = (s: number) => ((s - start) / (end - start || 1)) * 100 + '%';
const previous = computed(() => events.findLast(e => e.time < time.value));
const next = computed(() => events.find(e => e.time > time.value));
const current = computed(() => pickedEvent.value?.time === time.value && pickedEvent.value.kind !== 'end'
  ? pickedEvent.value : events.findLast(e => e.time <= time.value && time.value - e.time <= 3 && e.kind !== 'end'));
const shot = computed(() => current.value?.kind === 'shot' ? shots[current.value.index] : undefined);
const hit = computed(() => current.value?.kind === 'hit' ? incoming[current.value.index] : undefined);
const position = computed(() => playerAt(route, time.value));
const contacts = computed(() => contactsAt(map, time.value));
const support = computed(() => supportAt(map, time.value, position.value));
const change = computed(() => current.value?.support);
const reversal = computed(() => current.value?.flank);
const zones = computed(() => support.value && map.contacts?.length ? flanks.map(zone => ({
  ...zone, ...balanceIn(zone, position.value, support.value!.vehicles, contacts.value),
})) : []);
const maneuver = computed(() => !playing.value && !hideManeuver.value && current.value?.time === time.value
  ? current.value.maneuver : undefined);
const labels = computed(() => contactLabels([
  ...contacts.value.map(c => ({ ...c, id: c.number, ally: false, distance: undefined })),
  ...(showAllies.value ? support.value?.vehicles ?? [] : []).map(c => ({ ...c, id: c.letter, ally: true })),
], position.value));
const selectedTank = computed(() => labels.value.find(c => c.id === selected.value));
const angles = computed(() => position.value && separatedContacts(position.value, contacts.value, map.size));
const shotContext = computed(() => shot.value && positionContext(map, current.value!.index));
const source = computed(() => hit.value && incomingContext(map, current.value!.index));
const alternative = computed(() => shot.value && (shotContext.value?.comparison ?? earlierPosition(map, current.value!.index)));
const at = (p: MapPoint) => 'translate(' + p.x * 500 + ' ' + p.y * 500 + ')';
const coords = (p: MapPoint) => (p.x * 500).toFixed(1) + ' ' + (p.y * 500).toFixed(1);
const paths = route.map(segment => segment.map((p, i) => (i ? 'L' : 'M') + coords(p)));
const trail = computed(() => {
  let line = '';
  for (const [i, part] of route.entries()) {
    if (part[0].time > time.value) break;
    const count = part.findLastIndex(p => p.time <= time.value) + 1;
    line += paths[i].slice(0, count).join('');
  }
  return position.value ? line + 'L' + coords(position.value) : line;
});

let frame = 0;
function pause() {
  cancelAnimationFrame(frame);
  playing.value = false;
}
function seek(to: number) {
  pause();
  pickedEvent.value = undefined;
  selected.value = undefined;
  returnTo.value = undefined;
  selectedFlank.value = undefined;
  hideManeuver.value = false;
  time.value = Math.max(start, Math.min(end, to));
}
function showMap() {
  if (window.matchMedia('(max-width: 950px)').matches) {
    slider.value?.focus({ preventScroll: true });
    slider.value?.closest('dialog')?.scrollTo(0, 0);
  }
}
function jump(to: number, event?: ReplayEvent) {
  seek(to);
  pickedEvent.value = event;
  if (to === flankEvent?.time && showFlanks.value) selectedFlank.value = flankEvent.flank!.zone;
  slider.value?.closest('dialog')?.scrollTo(0, 0);
  showMap();
}
function highlightFlank(name: Flank['name']) {
  showFlanks.value = true;
  selectedFlank.value = selectedFlank.value === name ? undefined : name;
  showMap();
}
function toggleManeuver() {
  if (maneuver.value) hideManeuver.value = true;
  else jump(current.value!.time, current.value);
}
function compare(to: number) {
  const original = current.value!.time;
  jump(to);
  returnTo.value = original;
}
function selectTank(n: number | string) {
  pause();
  if (typeof n === 'string') showAllies.value = true;
  selected.value = selected.value === n ? undefined : n;
}
function pick(event: MouseEvent) {
  const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
  const x = (event.clientX - rect.left) * 500 / rect.width;
  const y = (event.clientY - rect.top) * 500 / rect.height;
  const marker = labels.value.find(c => Math.hypot(c.label.x - x, c.label.y - y) < 15);
  if (marker) selectTank(marker.id);
}
function play(until = end) {
  if (playing.value) return pause();
  if (time.value >= end) seek(start);
  pickedEvent.value = undefined;
  selected.value = undefined;
  returnTo.value = undefined;
  hideManeuver.value = false;
  playing.value = true;
  let last = performance.now();
  function tick(now: number) {
    time.value = Math.min(until, time.value + Math.max(0, now - last) * speed.value / 1000);
    last = now;
    if (time.value >= until) return pause();
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
}
function playClip(from: number, target: number) {
  jump(from);
  play(target);
}
watch(() => props.visible, pause);
onBeforeUnmount(pause);

function eventName(event: ReplayEvent) {
  if (event.move) return tr('Relocation · {0} → {1}', event.move.from, event.move.to);
  if (event.kind === 'start') return tr('Start');
  if (event.kind === 'end') return tr('End of route');
  if (event.kind === 'contact') return tr('First recorded enemy');
  if (event.flank) return tr('Outnumbered · {0}', tr(event.flank.zone));
  if (event.support && !event.support.advanced && !event.support.threat && !event.support.hit)
    return tr('Allies falling back');
  if (event.kind === 'support') return event.support?.threat || event.support?.hit
    ? tr('Consider falling back') : tr('Moving away from the team');
  if (event.kind === 'shot') return event.index === 0 ? tr('First shot') : tr('Shot {0}', event.index + 1);
  return incoming[event.index].name + ' · −' + number(incoming[event.index].lost) + ' HP';
}

const title = computed(() => {
  if (current.value) return eventName(current.value);
  if (time.value === end) return tr('End of route');
  return position.value ? tr('Your position') : tr('Gap in the recording');
});
const advice = computed(() => {
  const s = shot.value, ctx = shotContext.value, origin = source.value;
  if (reversal.value) return current.value?.maneuver
    ? tr('Consider regrouping towards {0} if the way is clear. Check for crossfire before you move.', current.value.maneuver.sector)
    : tr('Check the way back to cover before trading again. Can you hold the flank until help arrives?');
  if (change.value) {
    if (!change.value.hit && !change.value.threat && !change.value.advanced)
      return tr('Your allies moved back towards spawn. Check whether you can still hold this position or should regroup with them.');
    if (!change.value.hit && !change.value.threat)
      return tr('Before pushing farther down this flank, check whether a teammate can follow. If not, wait in cover.');
    if (change.value.fallback)
      return tr('An ally was in {0}. If the route was clear, consider falling back towards that sector before the next exchange.', change.value.fallback);
    return tr('This was a good time to check your way out. If the route was clear, consider falling back behind cover before the next exchange.');
  }
  if (origin?.otherSector) return tr('Hits came from {0} and {1}. Before peeking again, use cover to block one direction.', origin.otherSector, origin.sector);
  if (origin?.angle != null && Math.abs(origin.angle) >= 45)
    return tr('The shot that hit you came from a different direction. Before peeking again, check sector {0} as well.', origin.sector);
  if (hit.value) return origin
    ? tr('The shot came from {0}, about {1} m away.', origin.sector, number(origin.range)) + ' ' + tr('Before firing, check your way back to cover.')
    : tr('We know which tank hit you, but cannot confirm where it fired from.');
  if (ctx?.comparison) return tr('You fired in a similar direction {0} m away. A rise there may have screened your lower hull. If that spot is still safe, try firing from there.', ctx.comparison.metres);
  if (alternative.value) return tr('You fired in a similar direction {0} m away and lost no HP in the next 4 s. Compare the two positions before deciding where to peek.', alternative.value.metres);
  if (s?.lost && ctx?.repeatedLoss) return tr('You lost HP after more than one shot here. Next time, move to a different firing angle before peeking again.');
  if (angles.value) return tr('Check {0} and {1} before moving out. Can you keep cover on one side while watching the other?', ...angles.value);
  if (s?.lost && s.moved != null && s.moved <= 8) return tr('Next time, leave room to reverse. Pull back behind cover as soon as you fire and reload there.');
  if (s?.lost) return tr('Before the next shot, choose a spot where you can break the enemy’s line of fire with a short move.');
  if (current.value?.move) return tr('Before changing flanks, choose the next firing position and a place to stop if you come under fire.');
  if (s?.ridge) return tr('On a crest like this, ease forward just until you can fire, then reverse down the slope.');
  if (ctx && ctx.count >= 3) return tr('If you get spotted here, change your angle before the next shot so the enemy has to aim again.');
  if (!position.value) return tr('There is no reliable position here. Jump to the next event.');
  if (support.value?.nearby && contacts.value.length)
    return tr('An ally is close. Before peeking, check whether you can both fire at the same target.');
  if (contacts.value.length) return tr('Before firing, choose a way back into cover. Use the reload to look for another angle.');
  if (!shots.length && !incoming.length) return tr('Drag the slider to follow your route. Gaps in the recording are left open.');
  return tr('Use the timeline to review the approach to a shot or hit.');
});
</script>

<template>
  <section class="playback" :aria-label="$t('Battle timeline')">
    <template v-if="visible">
      <div class="player">
        <ReplayField :background="map.background" :label="clock(time) + ' · ' + (position ? sectorOf(position) : $t('Gap in the recording'))" @pick="pick">
          <g fill="none" stroke-linecap="round" stroke-linejoin="round">
            <circle v-if="position && showAllies && support?.vehicles.length" :transform="at(position)" :r="supportRadius * 500 / map.size"
              stroke="#92ffbb" stroke-opacity=".85" stroke-width="1.8" stroke-dasharray="6 6" fill="#50ed98" fill-opacity=".06" />
            <path :d="trail" stroke="#052832" stroke-width="6" />
            <path :d="trail" stroke="#68f7ee" stroke-width="3" />
            <g v-if="shot" :transform="at(shot) + ' rotate(' + shot.bearing + ')'">
              <path d="M0 0V-82m-9 13 9-13 9 13" stroke="#2d1f0b" stroke-width="7" />
              <path d="M0 0V-82m-9 13 9-13 9 13" stroke="#ffcd55" stroke-width="3.5" />
            </g>
            <circle v-if="alternative" :transform="at(shots[alternative.index])" r="13" stroke="white" stroke-width="3" stroke-dasharray="4 3" />
            <g v-if="hit?.from">
              <path :d="'M' + coords(hit.from) + 'L' + coords(hit)" stroke="#34151b" stroke-width="6" />
              <path :d="'M' + coords(hit.from) + 'L' + coords(hit)" stroke="#ff857d" stroke-width="3.5" stroke-dasharray="8 4" />
            </g>
          </g>
          <ReplayTactics :zones="showFlanks ? zones : []" :selected="selectedFlank" :player="position" :target="maneuver" />
          <g v-for="tank in labels" :key="tank.id" :class="tank.ally ? 'ally' : 'diamond'" class="marker">
            <g v-if="tank.offset" class="connector">
              <line :x1="tank.point.x" :y1="tank.point.y" :x2="tank.label.x" :y2="tank.label.y" />
              <circle :cx="tank.point.x" :cy="tank.point.y" r="4" />
            </g>
            <g :transform="'translate(' + tank.label.x + ' ' + tank.label.y + ')'">
              <title>{{ tank.name }} · {{ tank.sector }}</title>
              <circle v-if="tank.id === selected" r="18" stroke="#fff" stroke-width="3" fill="none" />
              <path :d="tank.ally ? 'M-9-9H9V9H-9Z' : 'M0 -14 14 0 0 14 -14 0Z'" />
              <text y="4.5">{{ tank.id }}</text>
            </g>
          </g>
          <g v-if="position" :transform="at(position)">
            <circle r="12" fill="#10212a" stroke="#fff" stroke-width="2" />
            <circle r="7" fill="#68f7ee" />
            <circle v-if="hit" r="17" stroke="#ff857d" stroke-width="4" fill="none" />
          </g>
          <text v-if="selectedTank" class="selected-tank" x="250" :y="selectedTank.y > .5 ? 46 : 479">
            {{ selectedTank.name }} · {{ selectedTank.sector }}
            <tspan v-if="selectedTank.distance != null"> · {{ number(Math.round(selectedTank.distance)) }} m</tspan>
          </text>
        </ReplayField>
        <div class="scrub">
          <div class="rail" aria-hidden="true">
            <div class="elapsed" :style="{ width: percent(time) }" />
            <i v-for="(s,i) in shots" :key="'s'+i" :style="{ left: percent(s.time) }" />
            <i v-for="(h,i) in incoming" :key="'h'+i" :style="{ left: percent(h.time) }" class="taken" />
            <i v-if="supportEvent" :style="{ left: percent(supportEvent.time) }" class="support" />
            <i v-if="flankEvent" :style="{ left: percent(flankEvent.time) }" class="flank" />
          </div>
          <input ref="slider" type="range" :min="start" :max="end" step="any" :value="time" :aria-label="$t('Battle time')"
            :aria-valuetext="clock(time)" @input="seek(($event.target as HTMLInputElement).valueAsNumber)"
            @keydown.left.prevent="seek(time - 1)" @keydown.right.prevent="seek(time + 1)" />
        </div>
        <div class="transport">
          <button class="btn" :disabled="!previous" :aria-label="$t('Previous event')" @click="previous && seek(previous.time)"><Icon name="chev" class="rotate-180" /></button>
          <button class="btn primary" :aria-label="playing ? $t('Pause') : $t('Play')" @click="play()"><Icon :name="playing ? 'pause' : 'play'" /></button>
          <button class="btn" :disabled="!next" :aria-label="$t('Next event')" @click="next && seek(next.time)"><Icon name="chev" /></button>
          <span class="time"><b>{{ clock(time) }}</b> / {{ clock(end) }}</span>
          <button class="btn" :aria-label="$t('Playback speed · {0}×', speed)" @click="speed = speed === 4 ? 1 : speed * 2">{{ speed }}×</button>
        </div>
        <div class="legend note">
          <span class="own">{{ $t('Your route') }}</span>
          <label v-if="map.allies"><input v-model="showAllies" type="checkbox" @change="selected = undefined" />{{ $t('Allies') }}</label>
          <span v-if="shots.length" class="shot">{{ $t('Your shot') }}</span>
          <span v-if="incoming.length" class="impact">{{ $t('Incoming hits') }}</span>
        </div>
      </div>
      <div class="review">
        <ReplayBalance v-if="zones.length" :zones="zones" :visible="showFlanks" :selected="selectedFlank"
          @toggle="showFlanks = !showFlanks; selectedFlank = undefined" @highlight="highlightFlank" />
        <div class="spread">
          <h4 class="eyebrow">{{ $t('Coach') }}</h4>
          <b class="location">{{ clock(time) }} · {{ position ? sectorOf(position) : '—' }}</b>
        </div>
        <div class="lesson">
          <h4 class="section-title" :class="{ negative: hit }">{{ title }}</h4>
          <p v-if="reversal">{{ $t('At {0} it was {1} vs {2}. Now it is {3} vs {4} on this part of the map.',
            clock(reversal.earlier), reversal.before.ours, reversal.before.enemies, reversal.now.ours, reversal.now.enemies) }}</p>
          <template v-if="change">
            <p>{{ change.advanced ? $t('You moved away from the group. No allies appear within {0} m here.', supportRadius)
              : $t('At {0} you were close to {1}. No allies appear within {2} m here.', clock(change.together), change.ally, supportRadius) }}
              <template v-if="change.threat">{{ $t('An enemy was close in {0}.', change.threat) }}</template>
            </p>
            <p v-if="change.hit" class="negative font-bold">{{ $t('At {0} you lost {1} HP.', clock(change.hit.time), number(change.hit.lost)) }}</p>
          </template>
          <p v-if="current?.move">{{ $t('Your last firing position was {0} m away.', number(current.move.metres)) }}</p>
          <p v-if="shot?.lost" class="negative font-bold">{{ $t('You lost {0} HP shortly after firing.', number(shot.lost)) }}</p>
          <p v-else-if="shot?.lost === 0" class="positive">{{ $t('You took no damage immediately after this shot.') }}</p>
          <p>{{ advice }}</p>
          <div v-if="current?.maneuver" class="direction">
            <button class="action chosen" :aria-pressed="!!maneuver" @click="toggleManeuver">
              <Icon name="next" />{{ $t('Manoeuvre towards {0}', current.maneuver.sector) }} · {{ current.maneuver.metres }} m
            </button>
            <span class="note">{{ $t('Direction only. Check the terrain.') }}</span>
          </div>
          <div v-if="returnTo != null || hit || shot || change || reversal || current?.kind === 'contact'" class="links">
            <button v-if="current && current.time - start >= 5" class="action chosen" @click="playClip(current.time - 5, current.time)"><Icon name="play" /> {{ $t('Watch the previous 5 s') }}</button>
            <button v-if="reversal" class="action chosen" @click="compare(reversal.earlier)">
              {{ $t('Compare at {0}', clock(reversal.earlier)) }} <Icon name="next" />
            </button>
            <button v-if="change" class="action chosen" @click="compare(change.together)">
              {{ $t('With allies at {0}', clock(change.together)) }} <Icon name="next" />
            </button>
            <button v-if="alternative" class="action chosen" @click="compare(shots[alternative.index].time)">
              {{ $t('Compare with shot {0}', alternative.index + 1) }} <Icon name="next" />
            </button>
            <button v-if="returnTo != null" class="action chosen" @click="jump(returnTo)">{{ $t('Back to {0}', clock(returnTo)) }}</button>
          </div>
        </div>
        <details v-if="support?.vehicles.length" class="team">
          <summary>
            <span>
              <b v-if="position">{{ $t('Allies within {0} m', supportRadius) }} · {{ support.nearby }}</b>
              <b v-else>{{ $t('Allies') }}</b>
              <span v-if="support.nearest" class="nearest">{{ $t('Closest recorded ally') }} · {{ support.nearest.letter }} · {{ support.nearest.name }} · {{ support.nearest.sector }} · {{ number(Math.round(support.nearest.distance!)) }} m</span>
            </span>
            <span class="note">{{ $t('Recorded') }} {{ support.vehicles.length }}/{{ support.alive }}</span><Icon name="chev" />
          </summary>
          <div class="contacts">
            <button v-for="ally in support.vehicles" :key="ally.letter" :aria-pressed="selected === ally.letter"
              @click="selectTank(ally.letter); showMap()">
              <b>{{ ally.letter }}</b><span>{{ ally.name }}</span><strong>{{ ally.sector }}</strong>
              <span v-if="ally.distance != null">{{ number(Math.round(ally.distance)) }} m</span>
            </button>
          </div>
        </details>
        <p v-if="!support" class="note support-note">{{ $t('No verified allied positions for this route.') }}</p>
        <p v-else-if="!support.alive" class="support-note">{{ $t('Last ally alive') }}</p>
        <p v-else-if="!support.vehicles.length" class="note support-note">{{ $t('No allied positions recorded at this time.') }}</p>
        <p v-else class="note support-note">{{ $t('Some positions may be missing. A nearby ally may have no clear shot.') }}</p>
        <SupportHistory v-if="review" :time="time" :change="review" :decision="supportEvent?.time ?? review.changedAt"
          @jump="jump" @play="playClip" />
        <h4 class="eyebrow">{{ $t('Key moments') }}</h4>
        <div class="moments">
          <button v-for="e in highlights" :key="e.kind + e.index" :aria-pressed="time === e.time && (e.kind === 'end' || current === e)" @click="jump(e.time, e)">
            <b>{{ clock(e.time) }}</b><i :class="e.kind" /><span>{{ eventName(e) }}</span>
            <span v-if="e.kind === 'shot' && shots[e.index].lost" class="negative">−{{ number(shots[e.index].lost!) }} HP</span>
            <Icon v-else name="chev" />
          </button>
        </div>
        <h4 class="eyebrow">{{ $t('Enemy positions') }} · {{ contacts.length }}</h4>
        <div v-if="contacts.length" class="contacts">
          <button v-for="enemy in contacts" :key="enemy.number" :aria-pressed="selected === enemy.number"
            @click="selectTank(enemy.number); showMap()">
            <b>{{ enemy.number }}</b><span>{{ enemy.name }}</span><strong>{{ enemy.sector }}</strong>
          </button>
        </div>
        <p v-else class="note mt-2">{{ map.contacts?.length ? $t('No enemy positions recorded at this time.') : $t('No verified enemy positions for this route.') }}</p>
        <p v-if="map.contacts?.length" class="note mt-2">{{ $t('Only positions recorded by your client are shown. The replay does not tell us who spotted each tank.') }}</p>
        <p v-if="!map.shotsVerified" class="note mt-2">{{ $t('The shots could not be matched reliably to your route.') }}</p>
        <p v-if="map.olderMap" class="note mt-2">{{ $t('The installed map version may differ from the replay, so terrain is not assessed.') }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.playback { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, .94fr); align-items: start; gap: 28px; }
.player { width: min(100%, clamp(300px, calc(90vh - 230px), 515px)); margin-inline: auto; position: sticky; top: 88px; }
.marker text { font-size: 13px; font-weight: bold; text-anchor: middle; fill: white; }
.marker { cursor: pointer; --rim: #ff9d93; --body: #6c141c; }
.marker.ally { --rim: #92ffbb; --body: #084630; }
.connector, .marker path { stroke: var(--rim); fill: var(--body); stroke-width: 2; }
.diamond path { stroke-width: 2.5; }
.marker:hover path { stroke: white; }
.selected-tank { font-weight: 700; font-size: 18px; text-anchor: middle; paint-order: stroke; stroke: #112128; stroke-width: 5; fill: white; pointer-events: none; }
.scrub { height: 44px; margin: 0 9px; position: relative; }
.rail, .elapsed { position: absolute; background: var(--control); height: 4px; inset: 20px 0 auto; border-radius: 2px; }
.elapsed { top: 0; background: var(--gold); }
.rail i { position: absolute; bottom: 6px; height: 8px; width: 3px; background: var(--gold); }
.rail .taken { top: 6px; background: var(--bad); }
.scrub input { position: absolute; width: calc(100% + 18px); height: 44px; left: -9px; appearance: none; background: transparent; cursor: pointer; }
.scrub input::-webkit-slider-thumb { appearance: none; width: 18px; height: 18px; background: var(--gold); border: 2px solid var(--card); border-radius: 50%; }
button { min-height: 44px; min-width: 44px; }
.transport, .legend, .legend span, .links, .contacts button { display: flex; align-items: center; gap: 6px; }
.transport button { padding: 0 10px; }
.transport .primary { width: 56px; }
.transport .primary svg { fill: currentColor; }
.time { flex: 1; text-align: center; color: var(--muted); white-space: nowrap; }
.time b { color: var(--fg); font-weight: bold; font-size: 16px; }
.legend, .links { flex-wrap: wrap; column-gap: 16px; }
.legend { justify-content: center; min-height: 36px; }
.legend label { display: flex; align-items: center; gap: 5px; cursor: pointer; min-height: 44px; }
.legend input { accent-color: var(--good); width: 15px; height: 15px; }
.legend span::before { content: ''; width: 4px; height: 10px; background: var(--gold); }
.legend .own::before { width: 16px; height: 3px; background: #68f7ee; outline: 1px solid #052832; }
.legend .impact::before { background: var(--bad); }
.location { color: var(--fg); font-size: 16px; }
.lesson { margin: 8px 0; padding: 12px 16px; background: var(--sub); border-left: 3px solid var(--gold); }
.lesson h4 { margin-bottom: 6px; }
.links { margin-bottom: -8px; }
.links button { padding: 0; text-align: left; }
.direction { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; margin-block: 8px 0; }
.direction button { padding-inline: 8px; border: 1px solid var(--gold); }
.moments { margin: 8px 0 18px; }
.moments button { width: 100%; padding: 0 10px; display: grid; grid-template-columns: 3em 10px 1fr auto; text-align: left; align-items: center; gap: 10px; border-top: 1px solid var(--line); }
.moments b, .moments svg, .contacts strong { color: var(--muted); }
.moments i { width: 9px; height: 9px; border-radius: 50%; border: 2px solid var(--muted); }
.moments .hit, .moments .contact { border-color: var(--bad); background: var(--bad); }
.moments .contact { border-radius: 0; transform: rotate(45deg); }
.moments .shot { border-color: var(--gold); background: var(--gold); }
.moments .support, .rail .support { border-color: var(--good); background: var(--good); border-radius: 1px; }
.rail .support { width: 8px; margin-left: -4px; }
.moments .flank, .rail .flank { border: none; background: var(--bad); clip-path: polygon(50% 0, 100% 100%, 0 100%); }
.rail .flank { width: 10px; height: 10px; margin-left: -5px; }
.team summary { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 5px 8px; cursor: pointer; }
.team summary:hover, .team[open] summary { background: var(--sub); }
.team summary b { color: var(--good); }
.team .note { margin-left: auto; white-space: nowrap; }
.team[open] summary svg { transform: rotate(90deg); }
.nearest { display: block; font-size: 13px; }
.support-note { margin: 2px 0 16px; padding-inline: 8px; }
.team .contacts b { color: var(--good); background: color-mix(in srgb, var(--good) 12%, transparent); }
.moments button:hover, .contacts button:hover { background: var(--sub); }
button[aria-pressed=true], button[aria-pressed=true]:hover { color: var(--gold); background: var(--gold-bg); box-shadow: inset 3px 0 var(--gold); }
button[aria-pressed=true] b, button[aria-pressed=true] svg { color: inherit; }
.contacts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 0 10px; margin-top: 8px; }
.contacts button { padding: 3px 8px; border-top: 1px solid var(--line); text-align: left; font-size: 13px; }
.contacts b { background: var(--error-bg); color: var(--bad); width: 24px; text-align: center; flex-shrink: 0; }
.contacts strong { margin-left: auto; }
.contacts strong, .contacts strong + span { white-space: nowrap; }
.review { min-width: 0; overflow-wrap: anywhere; }
@media (max-width: 950px) {
  .playback { grid-template-columns: minmax(0, 1fr); gap: 18px; }
  .player { position: static; width: min(100%, clamp(270px, calc(90vh - 286px), 515px)); }
}
@media (max-width: 430px) {
  .transport { gap: 3px; flex-wrap: wrap; }
  .transport .primary { width: 44px; }
  .time, .time b { font-size: 12px; }
  .moments button { gap: 6px; font-size: 13px; padding-inline: 5px; }
}
@media (max-width: 360px) {
  .transport { display: grid; grid-template-columns: 44px 44px 44px 1fr 44px; }
  .transport .time { grid-row: 1; grid-column: 1 / -1; }
  .transport button:last-child { grid-column: 5; }
}
</style>
