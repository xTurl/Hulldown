<script setup lang="ts">
import { computed, onMounted, shallowRef } from 'vue';
import type { SetupIcons, TankSetup } from '../../shared/types/tank-setup';
import { guideVersion } from '../data/tank-setups';
import { dateFormatter, fixed, number } from '../utils/format';
import { equipmentEffects, equipmentNames, roleNames, tankSetup } from '../utils/tankSetup';
import SetupIcon from './SetupIcon.vue';

const props = defineProps<{
  tankId: number;
  type?: string;
  tier?: number;
  setup?: TankSetup;
  loading: boolean;
  stale?: boolean;
}>();
const guide = computed(() => tankSetup(props.tankId, props.type, props.tier, props.setup));
const reviewDate = dateFormatter({ dateStyle: 'medium', timeZone: 'UTC' });
const equipment = computed(() => [...new Set(guide.value.builds.flatMap(build => build.items))]);
const hasExtra = computed(() => guide.value.crew.some(seat => seat.bonus.length));
const hasDuplicates = computed(() => guide.value.crew.some(seat => seat.number));
const originals = shallowRef<SetupIcons>({});
onMounted(async () => {
  originals.value = await window.api.getSetupIcons().catch(() => ({}));
});
</script>

<template>
  <div class="guide">
    <div v-if="!guide.crew.length && !guide.builds.length" class="blank" role="status">
      <template v-if="loading">{{ $t('Loading vehicle specifications…') }}</template>
      <template v-else>
        <h3>{{ $t('No setup available for this vehicle') }}</h3>
        <p>{{ $t('Refresh your tank data when online to check for compatible equipment and crew roles.') }}</p>
      </template>
    </div>
    <template v-else>
      <div class="spread">
        <h3 class="eyebrow">
          {{ $t('Standard equipment') }}
          <template v-if="guide.role"> · {{ $t(guide.role) }}</template>
        </h3>
        <span class="note">
          {{ $t(guide.role ? 'Role suggestions' : guide.byClass ? 'Class suggestions' : 'Vehicle guide') }} · WoT PC {{ guideVersion }}
          <template v-if="stale && setup"> · {{ $t('Cached vehicle data') }}</template>
        </span>
      </div>
      <div v-if="guide.builds.length" class="builds">
        <article v-for="(build, i) of guide.builds" :key="i">
          <h4><b>{{ i ? 'B' : 'A' }}</b>{{ $t(i ? 'Alternative equipment' : 'Suggested setup') }}</h4>
          <ul>
            <li v-for="item of build.items" :key="item">
              <SetupIcon :name="item" :original="originals[item]" />{{ $t(equipmentNames[item]) }}
            </li>
          </ul>
          <dl v-if="build.sample && guide.sampleSize" class="sample">
            <div>
              <dt>{{ $t('Popularity rank') }}</dt>
              <dd>#{{ build.sample.rank }} · {{ fixed(100 * build.sample.battles / guide.sampleSize, 2) }}%</dd>
            </div>
            <div><dt>{{ $t('Battles') }}</dt><dd>{{ number(build.sample.battles) }}</dd></div>
            <div><dt>{{ $t('Avg. damage dealt') }}</dt><dd>{{ number(build.sample.damage) }}</dd></div>
            <div><dt>{{ $t('Avg. assisted damage') }}</dt><dd>{{ number(build.sample.assist) }}</dd></div>
          </dl>
          <div v-else-if="guide.role" class="note unavailable">{{ $t('No Tomato.gg battle sample for this setup.') }}</div>
          <p>{{ $t(build.reason) }}</p>
        </article>
      </div>
      <p v-else class="note">{{ $t(guide.noSlots ? 'Tier I vehicles have no equipment slots.' : 'No complete set of compatible equipment found.') }}</p>
      <div v-if="guide.sampleSize && guide.sampleDate" class="spread note review">
        <span>{{ $t('These are battle averages for each combination of equipment types. Maps and player skill also affect results.') }}</span>
        <b>{{ number(guide.sampleSize) }} {{ $noun(guide.sampleSize, 'battle') }} · Tomato.gg · {{ reviewDate.format(Date.parse(guide.sampleDate)) }}</b>
      </div>
      <details v-if="equipment.length">
        <summary>{{ $t('What does each item do?') }}</summary>
        <dl class="effects">
          <div v-for="item of equipment" :key="item">
            <dt><SetupIcon :name="item" :original="originals[item]" />{{ $t(equipmentNames[item]) }}</dt>
            <dd>{{ $t(equipmentEffects[item]) }}</dd>
          </div>
        </dl>
        <p v-if="!tier || tier >= 6" class="note">{{ $t('From Tier VI, match equipment to the slot category for a larger bonus. Adjust the order to your slots.') }}</p>
      </details>

      <h3 class="eyebrow training">{{ $t('Crew training order') }}</h3>
      <template v-if="guide.crew.length">
        <p>{{ $t(guide.priority) }}</p>
        <div class="matrix">
          <table :aria-label="$t('Crew training order')">
            <thead>
              <tr>
                <th scope="col">{{ $t('Qualification') }}</th>
                <th v-for="n in 6" :key="n" scope="col">{{ n }}</th>
              </tr>
            </thead>
            <tbody v-for="(seat, index) of guide.crew" :key="index">
              <tr>
                <th scope="row">
                  <div><SetupIcon :name="seat.role" :original="originals[seat.role]" />{{ $t(roleNames[seat.role]) }} {{ seat.number ?? '' }}</div>
                </th>
                <td v-for="perk of seat.order" :key="perk">
                  <div><SetupIcon :name="perk" :original="originals[perk]" />{{ $t(perk) }}</div>
                </td>
              </tr>
              <tr v-for="bonus of seat.bonus" :key="bonus.role" class="bonus">
                <th scope="row">
                  <div><SetupIcon :name="bonus.role" :original="originals[bonus.role]" /><span>{{ $t(roleNames[bonus.role]) }}<small>{{ $t('Extra role') }}</small></span></div>
                </th>
                <td v-for="perk of bonus.order" :key="perk" colspan="2">
                  <div><SetupIcon :name="perk" :original="originals[perk]" />{{ $t(perk) }}</div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="hasExtra" class="note">{{ $t('Each bonus perk trains alongside two main perks. Read the highlighted rows in pairs of columns.') }}</p>
        <p v-if="hasDuplicates" class="note">{{ $t('Train matching perks on crew members with the same role. Their training levels are averaged.') }}</p>
        <p v-if="!guide.byClass && !guide.role" class="note">{{ $t('Hulldown training order based on crew perks seen in EU garages and the role of this vehicle.') }}</p>
      </template>
      <p v-else class="note">{{ $t('Crew roles are unavailable for this vehicle.') }}</p>
      <p class="note source">{{ $t('Hulldown suggestions for Random Battles. Your installed equipment and current perks are not read.') }}</p>
    </template>
  </div>
</template>

<style scoped>
.guide { margin-top: 20px; }
.builds { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 410px), 1fr)); gap: 16px; margin-top: 10px; }
article {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  background: var(--card);
  padding: 14px 18px;
  border-top: 2px solid var(--bar);
}
article:first-child { border-color: var(--gold); }
h4, li, dt, th div, td div { display: flex; align-items: center; gap: 10px; }
h4 { font: 800 20px/1.1 var(--display); }
h4 b { background: var(--sub); color: var(--muted); padding: 3px 7px; font-size: 16px; }
article:first-child b { background: var(--gold-bg); color: var(--gold); }
ul { display: flex; margin: 14px 0; gap: 10px; }
li { flex: 1; min-width: 0; font-size: 13px; font-weight: bold; line-height: 1.35; overflow-wrap: anywhere; }
svg, img { flex: none; color: var(--gold); }
li svg, li img { width: 48px; height: 48px; }
li svg { padding: 6px; }
th img { width: 26px; height: 26px; }
dt img, td img, td svg { width: 32px; height: 32px; }
article p { color: var(--muted); border-top: 1px solid var(--line); padding-top: 10px; }
summary { color: var(--gold); cursor: pointer; font-size: 13px; font-weight: bold; width: fit-content; padding: 8px 0; }
.sample { display: grid; grid-template-columns: repeat(4, auto); justify-content: space-between; gap: 8px; border-top: 1px solid var(--line); padding: 10px 0; }
.sample dt { font-size: 12px; color: var(--muted); }
.sample dd { font-weight: bold; font-variant-numeric: tabular-nums; }
.unavailable { flex: 1; display: flex; align-items: center; border-top: 1px solid var(--line); padding: 10px 0; }
.review { margin-top: 10px; }
.effects { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 390px), 1fr)); gap: 12px 24px; padding: 8px 0 12px; }
.effects dt { font-weight: bold; margin-bottom: 4px; }
.effects dd { color: var(--muted); }
.training { margin: 24px 0 8px; }
.matrix { overflow-x: auto; margin: 12px 0; }
table { width: 100%; min-width: 765px; table-layout: fixed; font-size: 13px; line-height: 1.35; background: var(--card); }
th, td { padding: 9px 8px; text-align: center; vertical-align: middle; }
th:first-child { width: 16%; text-align: left; padding-left: 14px; }
th div, td div { gap: 8px; }
th svg { width: 20px; height: 20px; }
td svg { padding: 6px; color: var(--muted); }
thead { color: var(--muted); font-size: 12px; background: var(--sub); }
tbody { border-top: 1px solid var(--line); }
tbody:hover { background: var(--card-hover); }
td { border-left: 1px solid var(--line); overflow-wrap: anywhere; }
td div { text-align: left; }
.bonus td div { justify-content: center; }
.bonus { background: var(--gold-bg); }
.bonus th { color: var(--gold); }
.bonus small { display: block; color: var(--muted); font-size: 11px; font-weight: normal; }
.note + .note:not(.source) { margin-top: 4px; }
.source { border-top: 1px solid var(--line); padding-top: 12px; margin-top: 18px; }
@container (max-width: 525px) {
  li { flex-direction: column; gap: 6px; text-align: center; }
}
@container (max-width: 430px) {
  .sample { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 1310px) {
  td div { flex-direction: column; text-align: center; padding-left: 0; gap: 4px; }
  td { padding: 8px 4px; }
}
@media (max-width: 1080px) {
  th:first-child { width: 145px; }
}
@media (max-width: 560px) {
  ul { flex-direction: column; }
  li { flex-direction: row; text-align: left; }
}
</style>
