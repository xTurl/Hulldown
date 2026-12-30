<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { BattleMap, MapPoint } from '../../shared/types/battle-map';
import { incomingContext, positionContext, sectorOf } from '../../shared/utils/firing-position';
import { healthAt, playerAt, separatedContacts, supportRadius } from '../../shared/utils/replay-positions';
import { balanceIn, flanksFor, openingFlankAxis, type Flank } from '../../shared/utils/replay-flanks';
import { earlierPosition, replayTimeline, type ReplayEvent } from '../../shared/utils/replay-timeline';
import { duration, number } from '../utils/format';
import { replayFocusReason } from '../utils/replay-focus';
import { useReplayTracking, type MarkerId } from '../composables/useReplayTracking';
import { useReplayCamera } from '../composables/useReplayCamera';
import ReplayLegend from './ReplayLegend.vue';
import ReplayTeams from './ReplayTeams.vue';
import ReplayTankIcon from './ReplayTankIcon.vue';
import ReplayGun from './ReplayGun.vue';
import ReplayHealth from './ReplayHealth.vue';
import { tr } from '../i18n';
import Icon from './Icon.vue';
import ReplayField from './ReplayField.vue';
import ReplayBalance from './ReplayBalance.vue';
import ReplayTactics from './ReplayTactics.vue';
import SupportHistory from './SupportHistory.vue';

const props = defineProps<{ map: BattleMap; visible: boolean }>();
const { map } = props;
const { route, incoming, shots } = map;
const axis = ref(openingFlankAxis(map));
const timeline = computed(() => replayTimeline(map, axis.value));
const { end, focus } = timeline.value;
const supportEvent = computed(() => timeline.value.highlights.find(e => e.support));
const flankEvent = computed(() => timeline.value.highlights.find(e => e.flank));
const start = route[0][0].time;
const time = ref(focus.time);
const atOpening = ref(true);
const openingReason = computed(() => atOpening.value && replayFocusReason(map, focus));
const speed = ref(1);
const playing = ref(false);
const pickedEvent = shallowRef<ReplayEvent | undefined>(focus);
const showFlanks = ref(false);
const showGuns = ref(true);
const showHealth = ref(true);
const selectedFlank = ref<Flank['name']>();
const hideManeuver = ref(false);
const slider = ref<HTMLInputElement>();
const returnTo = ref<number>();
const clock = (s: number) => s < 1 ? '0:00' : duration(Math.floor(s));
const percent = (s: number) => ((s - start) / (end - start || 1)) * 100 + '%';
const previous = computed(() => timeline.value.events.findLast(e => e.time < time.value));
const next = computed(() => timeline.value.events.find(e => e.time > time.value));
const current = computed(() => pickedEvent.value?.time === time.value && pickedEvent.value.kind !== 'end'
  ? pickedEvent.value : timeline.value.events.findLast(e => e.time <= time.value && time.value - e.time <= 3 && e.kind !== 'end'));
const shot = computed(() => current.value?.kind === 'shot' ? shots[current.value.index] : undefined);
const hit = computed(() => current.value?.kind === 'hit' ? incoming[current.value.index] : undefined);
const position = computed(() => playerAt(route, time.value));
const playerHp = computed(() => position.value && healthAt(map.health, time.value));
const hpText = (hp: NonNullable<ReturnType<typeof healthAt>>) => number(hp.current) + '/' + number(hp.max) + ' HP';
const teamColour = (tank: { ally: boolean; platoon?: boolean }) => tank.platoon ? 'platoon' : tank.ally ? 'green' : 'red';
const { contacts, support, markers, rows, selected, hovered, tracked, observation, trace,
  earlier, later, selectTank, showAllies, showEnemies, toggleTeam } = useReplayTracking(map, time, end, position);
const marker = computed(() => selected.value != null ? markers.value.find(t => t.id === selected.value) : undefined);
const { zoom, scale, origin, navigate } = useReplayCamera(() => selected.value == null ? position.value : marker.value);
const preview = computed(() => hovered.value != null && rows.value.find(row => row.id === hovered.value && row.sector));
const change = computed(() => current.value?.support);
const reversal = computed(() => current.value?.flank);
const zones = computed(() => support.value && map.contacts?.length ? flanksFor(axis.value).map(zone => ({
  ...zone, ...balanceIn(zone, position.value, support.value!.vehicles, contacts.value),
})) : []);
const maneuver = computed(() => !playing.value && !hideManeuver.value && current.value?.time === time.value
  ? current.value.maneuver : undefined);
const angles = computed(() => position.value && separatedContacts(position.value, contacts.value, map.size));
const shotContext = computed(() => shot.value && positionContext(map, current.value!.index));
const source = computed(() => hit.value && incomingContext(map, current.value!.index));
const alternative = computed(() => shot.value && (shotContext.value?.comparison ?? earlierPosition(map, current.value!.index)));
const at = (p: MapPoint) => 'translate(' + p.x * 500 + ' ' + p.y * 500 + ')';
const coords = (p: MapPoint) => (p.x * 500).toFixed(1) + ' ' + (p.y * 500).toFixed(1);
const trackedTrail = computed(() => marker.value && trace.value.length
  ? [...trace.value, marker.value].map(coords).join(' ') : undefined);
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
  atOpening.value = false;
  pickedEvent.value = undefined;
  returnTo.value = undefined;
  selectedFlank.value = undefined;
  hideManeuver.value = false;
  time.value = Math.max(start, Math.min(end, to));
}
function showMap() {
  if (window.matchMedia('(max-width: 950px)').matches) {
    slider.value?.focus({ preventScroll: true });
    slider.value?.closest('main')?.scrollTo(0, 0);
  }
}
function jump(to: number, event?: ReplayEvent) {
  seek(to);
  pickedEvent.value = event;
  if (to === flankEvent.value?.time && showFlanks.value) selectedFlank.value = flankEvent.value.flank!.zone;
  slider.value?.closest('main')?.scrollTo(0, 0);
  showMap();
}
defineExpose({
  showEvent(kind: 'hit' | 'shot', index: number) {
    const event = timeline.value.events.find(e => e.kind === kind && e.index === index);
    if (!event) return;
    selected.value = undefined;
    jump(event.time, event);
    slider.value?.focus({ preventScroll: true });
  },
});
function goToStart() {
  jump(start);
  slider.value?.focus({ preventScroll: true });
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
function track(id: MarkerId) {
  const to = selectTank(id);
  if (to != null) jump(to);
  else showMap();
}
function rotateFlanks() {
  axis.value = axis.value === 'x' ? 'y' : 'x';
  if (focus.kind === 'flank') atOpening.value = false;
  selectedFlank.value = undefined;
  showFlanks.value = true;
  pickedEvent.value = undefined;
  returnTo.value = undefined;
  hideManeuver.value = false;
  showMap();
}
function play(until = end) {
  if (playing.value) return pause();
  atOpening.value = false;
  if (time.value >= end) seek(start);
  pickedEvent.value = undefined;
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
        <ReplayField :background="map.background" :zoom-background="map.zoomBackground" :scale="scale" :origin="origin" @navigate="navigate"
          :label="clock(time) + ' · ' + (position ? sectorOf(position) : $t('Gap in the recording'))">
          <g :transform="'translate(' + -origin.x * 500 + ' ' + -origin.y * 500 + ') scale(' + scale + ')'">
            <g class="lines" fill="none" stroke-linecap="round" stroke-linejoin="round">
              <circle v-if="position && showAllies && support?.vehicles.length" :transform="at(position)" :r="supportRadius * 500 / map.size"
                stroke="#92ffbb" stroke-opacity=".85" stroke-width="1.8" stroke-dasharray="6 6" fill="#50ed98" fill-opacity=".06" />
              <path :d="trail" stroke="#052832" stroke-width="6" />
              <path :d="trail" stroke="#68f7ee" stroke-width="3" />
              <g v-if="shot" :transform="at(shot) + ' rotate(' + shot.bearing + ') scale(' + 1 / scale + ')'">
                <path d="M0 0V-82m-9 13 9-13 9 13" stroke="#2d1f0b" stroke-width="7" />
                <path d="M0 0V-82m-9 13 9-13 9 13" stroke="#ffcd55" stroke-width="3.5" />
              </g>
              <circle v-if="alternative" :transform="at(shots[alternative.index])" :r="13 / scale" stroke="white" stroke-width="3" stroke-dasharray="4 3" />
              <g v-if="hit?.from">
                <path :d="'M' + coords(hit.from) + 'L' + coords(hit)" stroke="#34151b" stroke-width="6" />
                <path :d="'M' + coords(hit.from) + 'L' + coords(hit)" stroke="#ff857d" stroke-width="3.5" stroke-dasharray="8 4" />
              </g>
            </g>
            <ReplayTactics class="lines" :scale="scale" :zones="showFlanks ? zones : []" :selected="selectedFlank" :player="position" :target="maneuver" />
            <g v-if="tracked && trackedTrail" class="lines" fill="none" stroke-linecap="round" stroke-linejoin="round">
              <polyline :points="trackedTrail" stroke="#0c141b" stroke-width="6" />
              <polyline :points="trackedTrail" :class="teamColour(tracked)" stroke="var(--marker)" stroke-width="3" />
            </g>
            <g v-for="tank in markers" :key="tank.id" class="marker" :transform="at(tank)"
              :class="[teamColour(tank), { focused: tank.id === selected || tank.id === hovered, dim: observation && tank.id !== selected && tank.id !== hovered }]"
              @click="track(tank.id)" @mouseenter="hovered = tank.id" @mouseleave="hovered = undefined">
              <title>{{ [tank.name, tank.platoon && $t('Your platoon'), tank.sector, tank.hp && hpText(tank.hp), $t('Track vehicle')].filter(Boolean).join(' · ') }}</title>
              <g :transform="'scale(' + .64 / scale + ')'">
                <circle r="16" fill="transparent" />
                <circle v-if="tank.id === selected || tank.id === hovered" r="17.5" stroke="#142330" stroke-width="5" fill="#122027a6" />
                <circle v-if="tank.id === selected || tank.id === hovered" r="17.5" stroke="white" stroke-width="2.5" fill="none"
                  :stroke-dasharray="tank.id === selected ? undefined : '5 3'" />
                <ReplayHealth v-if="showHealth && tank.hp" :hp="tank.hp" />
                <ReplayTankIcon x="-14" y="-14" width="28" height="28" :type="tank.tankType"
                  :transform="showHealth && tank.hp ? 'scale(.68)' : undefined" />
                <ReplayGun v-if="showGuns && tank.gunBearing != null" :bearing="tank.gunBearing" />
              </g>
            </g>
            <g v-if="position" :transform="at(position) + ' scale(' + .86 / scale + ')'" color="#68f7ee" pointer-events="none">
              <title>{{ $t('You') }}{{ playerHp ? ' · ' + hpText(playerHp) : '' }}</title>
              <ReplayHealth v-if="showHealth && playerHp" :hp="playerHp" />
              <circle :r="showHealth && playerHp ? 9 : 12" fill="#10212a" stroke="#fff" stroke-width="2" />
              <circle r="7" fill="#68f7ee" />
              <circle v-if="hit" r="18" stroke="#ff857d" stroke-width="4" fill="none" />
              <ReplayGun v-if="showGuns && position.gunBearing != null" :bearing="position.gunBearing" color="#68f7ee" />
            </g>
          </g>
        </ReplayField>
        <div class="scrub">
          <div class="rail" aria-hidden="true">
            <div v-if="tracked" class="windows" :class="teamColour(tracked)">
              <span v-for="w in tracked.windows" :key="w.start" :style="{ left: percent(w.start), width: (Math.min(w.end, end) - w.start) / (end - start || 1) * 100 + '%' }" />
            </div>
            <div class="elapsed" :style="{ width: percent(time) }" />
            <i v-for="(s,i) in shots" :key="'s'+i" :style="{ left: percent(s.time) }" />
            <i v-for="(h,i) in incoming" :key="'h'+i" :style="{ left: percent(h.time) }" class="taken" />
            <i v-if="supportEvent" :style="{ left: percent(supportEvent.time) }" class="support" />
            <i v-if="flankEvent" :style="{ left: percent(flankEvent.time) }" class="flank" />
          </div>
          <input ref="slider" type="range" :min="start" :max="end" step="any" :value="time" :aria-label="$t('Battle time')"
            :aria-valuetext="clock(time)" @input="seek(($event.target as HTMLInputElement).valueAsNumber)"
            @keydown.space.prevent="!$event.repeat && play()" @keydown.left.prevent="seek(time - 1)" @keydown.right.prevent="seek(time + 1)" />
        </div>
        <div class="transport">
          <button class="btn rewind" :aria-label="$t('Go to start')" :title="$t('Go to start')" @click="goToStart">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
              <path d="M2 2h2v12H2zM14 2 5 8l9 6z" />
            </svg>
          </button>
          <button class="btn" :disabled="!previous" :aria-label="$t('Previous event')" @click="previous && seek(previous.time)"><Icon name="chev" class="rotate-180" /></button>
          <button class="btn primary" :aria-label="playing ? $t('Pause') : $t('Play')" @click="play()"><Icon :name="playing ? 'pause' : 'play'" /></button>
          <button class="btn" :disabled="!next" :aria-label="$t('Next event')" @click="next && seek(next.time)"><Icon name="chev" /></button>
          <span class="time"><b>{{ clock(time) }}</b> / {{ clock(end) }}</span>
          <button class="btn zoom" :aria-pressed="zoom" :aria-label="$t(zoom ? 'Show full map' : 'Zoom in on vehicle')"
            :title="$t(zoom ? 'Show full map' : 'Zoom in on vehicle')" @click="zoom = !zoom">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6M6 10h8" /><path v-if="!zoom" d="M10 6v8" />
            </svg>
          </button>
          <button class="btn" :aria-label="$t('Playback speed · {0}×', speed)" @click="speed = speed === 4 ? 1 : speed * 2">{{ speed }}×</button>
        </div>
      </div>
      <div class="review">
        <div class="spread">
          <h4 class="eyebrow">{{ $t('Coach') }}</h4>
          <span v-if="playerHp && showHealth" class="note ml-auto">{{ $t('You') }} · {{ hpText(playerHp) }}</span>
          <b class="location">{{ clock(time) }} · {{ position ? sectorOf(position) : '—' }}</b>
        </div>
        <div v-if="openingReason" class="opening">
          <div>
            <b>{{ $t('Coach picked this moment · {0}', clock(focus.time)) }}</b>
            <span>{{ openingReason }}</span>
          </div>
          <button class="action chosen" @click="goToStart">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
              <path d="M2 2h2v12H2zM14 2 5 8l9 6z" />
            </svg>
            {{ $t('Go to start') }}
          </button>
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
        <ReplayBalance v-if="zones.length" :zones="zones" :visible="showFlanks" :selected="selectedFlank"
          @toggle="showFlanks = !showFlanks; selectedFlank = undefined" @highlight="highlightFlank" @rotate="rotateFlanks" />
        <ReplayLegend v-model:show-guns="showGuns" v-model:show-health="showHealth" :has-allies="!!map.allies" :has-enemies="!!map.contacts?.length"
          :allies="showAllies" :enemies="showEnemies" @toggle="toggleTeam" />
        <div v-if="rows.length" class="tracking" :class="tracked && teamColour(tracked)">
          <template v-if="tracked">
            <ReplayTankIcon :type="tracked.tankType" />
            <div class="identity">
              <b :title="tracked.name">{{ tracked.id }} · {{ tracked.name }}</b>
              <span v-if="observation">{{ observation.sector }}<template v-if="observation.distance != null"> · {{ number(Math.round(observation.distance)) }} m</template><template v-if="observation.hp"> · {{ hpText(observation.hp) }}</template></span>
              <span v-else-if="tracked.destroyedAt != null && time >= tracked.destroyedAt">{{ $t('Destroyed') }} · {{ clock(tracked.destroyedAt) }}</span>
              <span v-else>{{ $t('No contact') }}<template v-if="later != null"> → {{ clock(later) }}</template></span>
            </div>
            <button :disabled="earlier == null" :aria-label="$t('Previous sighting')" :title="$t('Previous sighting')" @click="earlier != null && jump(earlier)">
              <Icon name="chev" class="rotate-180" />
            </button>
            <button :disabled="later == null" :aria-label="$t('Next sighting')" :title="$t('Next sighting')" @click="later != null && jump(later)">
              <Icon name="chev" />
            </button>
            <button :aria-label="$t('Stop tracking')" :title="$t('Stop tracking')" @click="selected = undefined"><Icon name="close" /></button>
          </template>
          <span v-else-if="preview" class="note">
            <b :class="teamColour(preview)">{{ preview.id }} · {{ preview.name }}</b>
            {{ preview.sector }}<template v-if="preview.distance != null"> · {{ number(Math.round(preview.distance)) }} m</template>
            <template v-if="preview.hp"> · {{ hpText(preview.hp) }}</template>
          </span>
          <span v-else class="note"><Icon name="coach" />{{ $t('Select a tank on the map or in the list to track it.') }}</span>
        </div>
        <ReplayTeams v-if="rows.length" :rows="rows" :partial="map.partial" :support="support" :time="time" :located="!!position"
          :selected="selected" :hovered="hovered" @select="track" @hover="hovered = $event" />
        <p v-else class="note mb-3">{{ $t('No verified vehicle positions for this route.') }}</p>
        <SupportHistory v-if="timeline.review" :time="time" :change="timeline.review" :decision="supportEvent?.time ?? timeline.review.changedAt"
          @jump="jump" @play="playClip" />
        <h4 class="eyebrow">{{ $t('Key moments') }}</h4>
        <div class="moments">
          <button v-for="e in timeline.highlights" :key="e.kind + e.index" :aria-pressed="time === e.time && (e.kind === 'end' || current === e)" @click="jump(e.time, e)">
            <b>{{ clock(e.time) }}</b><i :class="e.kind" /><span>{{ eventName(e) }}</span>
            <span v-if="e.kind === 'shot' && shots[e.index].lost" class="negative">−{{ number(shots[e.index].lost!) }} HP</span>
            <Icon v-else name="chev" />
          </button>
        </div>
        <p v-if="map.partial" class="note mt-2">{{ $t('The replay ends before the final results. Team losses and incoming hits are unavailable.') }}</p>
        <p v-if="!map.shotsVerified" class="note mt-2">{{ $t('The shots could not be matched reliably to your route.') }}</p>
        <p v-if="map.olderMap" class="note mt-2">{{ $t('The installed map version may differ from the replay, so terrain is not assessed.') }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.playback {
  --side-length: clamp(324px, calc(100vh - var(--top) - 102px), 980px);
  display: grid;
  max-width: calc(var(--side-length) + var(--gap) + 620px);
  grid-template-columns: min(var(--side-length), 56%) minmax(0, 1fr);
  margin-inline: auto;
  align-items: start;
  gap: var(--gap);
}
.player { position: sticky; top: var(--top); min-width: 0; }
.lines :deep(*) { vector-effect: non-scaling-stroke; }
.marker { cursor: pointer; color: var(--marker); }
.marker.dim { opacity: .63; }
.marker.focused { filter: drop-shadow(0 1px 3px #000); }
.green { --team: var(--good); --marker: #85ffad; --outline: #0a3623; }
.red { --team: var(--bad); --marker: #ff7771; --outline: #401318; }
.platoon { --team: var(--gold); --marker: #ffb648; --outline: #492700; }
.opening { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 1px 10px;
  min-height: 46px; background: var(--gold-bg); font-size: 13px; line-height: 1.35; }
.opening b { display: block; color: var(--gold); }
.opening button { display: flex; gap: 5px; align-items: center; flex-shrink: 0; font-size: 13px; }
.tracking { display: flex; align-items: center; min-height: 46px; background: var(--sub); padding-left: 8px; }
.tracking > svg { width: 26px; flex-shrink: 0; color: var(--team); }
.identity { min-width: 0; flex: 1; padding-left: 8px; font-size: 13px; }
.tracking b { color: var(--team); }
.identity b { display: block; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.identity span { color: var(--muted); }
.tracking .note { display: flex; align-items: center; gap: 7px; margin-inline: auto; line-height: 1.25; padding-right: 6px; }
.tracking button { display: grid; place-items: center; }
.tracking button:disabled { opacity: .38; }
.tracking button:enabled:hover { background: var(--sub); color: var(--gold); }
.windows span { position: absolute; top: -19px; height: 4px; min-width: 1px; border-radius: 2px; background: var(--team); }
.scrub { height: 44px; margin: 0 9px; position: relative; }
.rail, .elapsed { position: absolute; background: var(--control); height: 4px; inset: 20px 0 auto; border-radius: 2px; }
.elapsed { top: 0; background: var(--gold); }
.rail i { position: absolute; bottom: 6px; height: 8px; width: 3px; background: var(--gold); }
.rail .taken { top: 6px; background: var(--bad); }
.scrub input { position: absolute; width: calc(100% + 18px); height: 44px; left: -9px; appearance: none; background: transparent; cursor: pointer; }
.scrub input::-webkit-slider-thumb { appearance: none; width: 18px; height: 18px; background: var(--gold); border: 2px solid var(--card); border-radius: 50%; }
button { min-height: 44px; min-width: 44px; }
.transport, .links { display: flex; align-items: center; gap: 6px; }
.transport button { padding: 0 10px; }
.transport .primary { width: 56px; }
.transport .primary svg { fill: currentColor; }
.time { flex: 1; text-align: center; color: var(--muted); white-space: nowrap; }
.time b { color: var(--fg); font-weight: bold; font-size: 16px; }
.links { flex-wrap: wrap; column-gap: 16px; }
.location { color: var(--fg); font-size: 16px; }
.lesson { margin: 8px 0; padding: 12px 16px; background: var(--sub); border-left: 3px solid var(--gold); }
.lesson h4 { margin-bottom: 6px; }
.links { margin-bottom: -8px; }
.links button { padding: 0; text-align: left; }
.direction { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; margin-block: 8px 0; }
.direction button { padding-inline: 8px; border: 1px solid var(--gold); }
.moments { margin: 8px 0 18px; }
.moments button { width: 100%; padding: 0 10px; display: grid; grid-template-columns: 3em 10px 1fr auto; text-align: left; align-items: center; gap: 10px; border-top: 1px solid var(--line); }
.moments b, .moments svg { color: var(--muted); }
.moments i { width: 9px; height: 9px; border-radius: 50%; border: 2px solid var(--muted); }
.moments .hit, .moments .contact { border-color: var(--bad); background: var(--bad); }
.moments .contact { border-radius: 0; transform: rotate(45deg); }
.moments .shot { border-color: var(--gold); background: var(--gold); }
.moments .support, .rail .support { border-color: var(--good); background: var(--good); border-radius: 1px; }
.rail .support { width: 8px; margin-left: -4px; }
.moments .flank, .rail .flank { border: none; background: var(--bad); clip-path: polygon(50% 0, 100% 100%, 0 100%); }
.rail .flank { width: 10px; height: 10px; margin-left: -5px; }
.moments button:hover { background: var(--sub); }
button[aria-pressed=true], button[aria-pressed=true]:hover { color: var(--gold); background: var(--gold-bg); box-shadow: inset 3px 0 var(--gold); }
button[aria-pressed=true] b, button[aria-pressed=true] svg { color: inherit; }
.review { min-width: 0; overflow-wrap: anywhere; }
@media (max-width: 950px) {
  .playback { --side-length: clamp(310px, calc(100vh - 208px), 720px); grid-template-columns: minmax(0, 1fr); gap: 18px; max-width: 720px; }
  .player { position: static; width: min(100%, var(--side-length)); margin-inline: auto; }
}
@media (max-width: 430px) {
  .transport { gap: 3px; flex-wrap: wrap; }
  .transport .primary { width: 44px; }
  .time, .time b { font-size: 12px; }
  .moments button { gap: 6px; font-size: 13px; padding-inline: 5px; }
}
@media (max-width: 405px) {
  .transport { display: grid; grid-template-columns: repeat(4, 44px) 1fr 44px 44px; }
  .transport .time { grid-row: 1; grid-column: 1 / -1; }
  .transport .zoom { grid-column: 6; }
}
</style>
