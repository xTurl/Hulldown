import { fieldTrees, statNames, type Changes, type FieldStat, type Side } from '../data/field-modifications';
import { fieldVehicleById } from '../data/field-vehicles';

const levels = ['II', 'IV', 'V', 'VII', 'VIII'] as const;
type Level = typeof levels[number];
type Advice = { reason: string; picks?: Partial<Record<Level, Side>> };

// Tank-specific priorities for Random Battles. Only override steps where the
// vehicle benefits from a different trade-off than the rest of its role.
export const vehicleAdvice: Partial<Record<number, Advice>> = {
  70209: {
    picks: { VIII: 'left' },
    reason: 'Let the sight settle between the two shots. The extra engine power helps you change flanks while the magazine refills.',
  },
  7169: { reason: 'Use the extra top speed to reach a ridge first. Turn the turret towards the crossing before you arrive.' },
  3473: {
    picks: { VII: 'right' },
    reason: 'When trading on a corner, give up some top speed to bring the 152 mm gun onto target sooner.',
  },
  6929: {
    picks: { V: 'left' },
    reason: 'Shorten artillery stuns and protect the engine. Removing the padding helps this slow tank reach the fight.',
  },
  9489: { reason: 'The extra speed helps between corners. Keep the ammo rack protected so a hit does not delay your next shot.' },
  6209: { reason: 'Reduce dispersion between magazine shots and keep the reverse speed to disengage after the burst.' },
  51057: { reason: 'Use the smaller aiming circle for the first shot. Leave time to aim again before firing the second.' },
  5377: { reason: 'Cross soft ground faster and aim at the corner before exposing the pike nose.' },
  22017: { reason: 'Keep up with friendly mediums and use the extra hit points to contest the first position.' },
  10785: { reason: 'Reverse after each shot to hide the cupola. The lighter hull helps when you peek again.' },
  15697: {
    picks: { VIII: 'left' },
    reason: 'From a ridge, protect the crew against artillery and use the extra reverse speed to hide the turret.',
  },
  14609: { reason: 'Take the tighter aiming circle for distant weak spots. Wait for full aim after changing positions.' },
  16897: {
    picks: { IV: 'left', VII: 'left' },
    reason: 'Limit dispersion while circling a target. Extra top speed helps you follow a push at the cost of view range.',
  },
  5265: {
    picks: { VIII: 'left' },
    reason: 'Prioritize engine power for the opening climb. Leave time to aim after switching out of turbo mode.',
  },
  2561: { reason: 'Take a fully aimed shot from the second line, then use the extra reverse speed to get back into cover.' },
  51361: { reason: 'Keep your distance and use concealment while the next shell loads. Avoid exposing the hull to take the last shot.' },
  2417: {
    picks: { VIII: 'left' },
    reason: 'Keep the gun steady through the short burst. Use the extra speed to relocate during the long reload.',
  },
  60225: { reason: 'Use concealment to line up the first shot. Stop moving to make the most of the improved sight.' },
  61505: { reason: 'Use engine power to accelerate out of a bush. The extra reverse speed helps you leave without turning.' },
  19009: {
    picks: { IV: 'left', VII: 'right', VIII: 'left' },
    reason: 'Use the periscope to offset the short view range and spot moving enemies on your scouting runs.',
  },
  19201: { reason: 'Stay hidden in a forward bush and use the narrow viewing angle to find scouts behind foliage.' },
  17217: { reason: 'Keep the gun steady as you turn the turret during a burst. Use sensitive optics to scout between magazines.' },
  64817: {
    picks: { IV: 'left' },
    reason: 'Reload faster to punish exposed targets. Keep the extra reverse speed for leaving a spotting position.',
  },
  8737: { reason: 'Strengthen the tracks to keep the front armor facing the enemy. Reload sooner to discourage a flank.' },
  52561: { reason: 'Shorten the reload to keep opponents tracked. The reinforced suspension helps you stay in position.' },
  4737: {
    picks: { VIII: 'left' },
    reason: 'Aim from siege mode and keep concealment after firing. Extra engine power helps when moving to the next ridge.',
  },
  19217: { reason: 'Reduce dispersion at long range and aim sooner after turning the hull to follow a moving target.' },
  45057: { reason: 'Use the smaller aiming circle from a bush and let allies spot to offset the shorter view range.' },
  13905: {
    picks: { V: 'right' },
    reason: 'Use view range to find a target before firing the 183 mm gun. Reverse immediately after the shot.',
  },
  16417: { reason: 'Move away from your firing position after each shot. Traverse the gun within its wide arc to preserve aim.' },
  8481: { reason: 'Prioritize accuracy and aiming speed. Move during the long reload to avoid counter-battery fire.' },
};

const lowerIsBetter = new Set<FieldStat>([
  'moving', 'hullBloom', 'gunBloom', 'shotBloom', 'circle', 'reload', 'enemyMoving', 'enemyBush',
  'enginePenalty', 'ammoPenalty', 'gunPenalty', 'stun', 'repeatStun', 'he', 'ram',
]);

function effects(changes: Changes, direction = 1) {
  return (Object.keys(changes) as FieldStat[]).map(stat => {
    const value = direction * changes[stat]!;
    return {
      stat, name: statNames[stat], value,
      unit: stat === 'forward' || stat === 'reverse' ? ' km/h' : '%',
      beneficial: lowerIsBetter.has(stat) ? value < 0 : value > 0,
    };
  });
}

export function fieldGuide(id: number, tier?: number) {
  const tank = fieldVehicleById.get(id);
  // A class alone cannot identify the tree. Reject conflicting WG metadata.
  if (!tank || (tier && tier !== tank.tier)) return;
  const tree = fieldTrees[tank.role];
  const advice = vehicleAdvice[id];
  const standard: Changes = {};
  const count = tank.tier === 10 ? 5 : tank.tier === 9 ? 4 : 3;
  const rows = tree.steps.slice(0, count).map(([[left, right, changes], pick, bonus], index) => {
    const level = levels[index];
    for (const effect of effects(bonus)) {
      standard[effect.stat] = (standard[effect.stat] ?? 0) + effect.value;
    }
    return {
      level, pick: advice?.picks?.[level] ?? pick,
      options: {
        left: { name: left[0], icon: left[1], effects: effects(changes) },
        right: { name: right[0], icon: right[1], effects: effects(changes, -1) },
      },
    };
  });
  return { tank, role: tree.role, reason: advice?.reason ?? tree.reason, byRole: !advice, rows, standard: effects(standard) };
}
