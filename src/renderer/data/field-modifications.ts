import type { FieldIcon } from '../../shared/types/tank-setup';

// WoT PC 2.4.2. The two sides of each pair have opposite signed changes.
// Values are percentages except forward and reverse speed, in km/h.
export const statNames = {
  hp: 'Hit points',
  moving: 'Dispersion on the move',
  hullBloom: 'Dispersion on hull traverse',
  gunBloom: 'Dispersion on gun traverse',
  shotBloom: 'Dispersion after firing',
  circle: 'Aiming circle size',
  aiming: 'Aiming speed',
  reload: 'Reload time',
  cooling: 'Gun cooling rate',
  shell: 'Shell velocity',
  minimum: 'Minimum damage and penetration',
  terrain: 'Terrain crossing capacity',
  hull: 'Hull traverse speed',
  turret: 'Turret or gun traverse speed',
  forward: 'Top forward speed',
  reverse: 'Top reverse speed',
  engine: 'Engine power',
  camo: 'Concealment',
  view: 'View range',
  stealth: 'Concealment after firing',
  enemyMoving: 'Moving enemy concealment',
  enemyBush: 'Enemy concealment behind foliage',
  suspension: 'Suspension durability',
  tracks: 'Suspension repair speed',
  repairs: 'Repair speed',
  modules: 'Ammo rack, fuel tank and engine durability',
  enginePenalty: 'Damaged engine penalty',
  ammoPenalty: 'Damaged ammo rack penalty',
  gunPenalty: 'Dispersion with a damaged gun',
  stun: 'Stun duration',
  repeatStun: 'Additional stun duration',
  crew: 'Crew protection',
  he: 'HE damage taken by armor',
  ram: 'Ramming damage taken',
  impact: 'Ramming damage dealt',
};

export type FieldStat = keyof typeof statNames;
export type Changes = Partial<Record<FieldStat, number>>;
type Option = [name: string, icon: FieldIcon];
export type FieldPair = [left: Option, right: Option, leftChanges: Changes];

const heavySuspension: FieldPair = [
  ['All-Terrain Suspension', 'additionalGrousers'], ['Lightweight Suspension', 'betterFriction'],
  { terrain: 7, hull: -5, suspension: -10 },
];
const heavySight: FieldPair = [
  ['Parallax Adjustment', 'improvedScope'], ['Aiming Gears Lapping', 'improvedAimingHandling'],
  { circle: -3, aiming: -5 },
];
const heavyVision: FieldPair = [
  ['Sound Insulation', 'improvedSpallingResistance'], ['Periscope Electric Drive', 'improvedObservationDevice'],
  { stun: -10, repeatStun: -15, view: -3 },
];
const assaultProtection: FieldPair = [
  ['Additional Noise Insulation', 'improvedSpallingResistance'], ['Padding Removal', 'improvedSpeedIndicator'],
  { he: -15, ram: -15, stun: -8, crew: 20, hull: -5, forward: -2 },
];
const assaultModules: FieldPair = [
  ['Auxiliary Safety System', 'reinforcedInteriorModules'], ['Lightweight Mounting Points', 'improvedTurretTurningWheels'],
  { modules: 30, repairs: 5, turret: -5, gunBloom: 5 },
];
const breakthroughPower: FieldPair = [
  ['Power Supply Rewiring (Setup 1)', 'improvedSpeedIndicator'], ['Power Supply Rewiring (Setup 2)', 'improvedTurretTurningWheels'],
  { forward: 4, turret: -7, aiming: -5 },
];
const breakthroughPlatform: FieldPair = [
  ['Reinforced Platform', 'increasedThickness'], ['Lightweight Platform', 'improvedChassisStability'],
  { hp: 2, moving: 4, hullBloom: 4 },
];
const versatilePower: FieldPair = [
  ['Power Output Tuning (Setup 1)', 'improvedSpeedIndicatorBackwards'], ['Power Output Tuning (Setup 2)', 'improvedTurretTurningWheels'],
  { reverse: 2, turret: -10 },
];
const versatileHull: FieldPair = [
  ['Reinforced Hull', 'improvedSpallingResistance'], ['Lightweight Hull', 'improvedChassisStability'],
  { he: -15, ram: -15, stun: -8, crew: 20, moving: 4, hullBloom: 4 },
];
const supportMobility: FieldPair = [
  ['Focus on Mobility', 'improvedSpeedIndicatorBackwards'], ['Focus on Firepower', 'improvedGunBreech'],
  { reverse: 3, reload: 3 },
];
const supportGun: FieldPair = [
  ['Heavyweight Gun', 'increasedThickness'], ['Lightweight Gun', 'improvedAimingHandling'],
  { hp: 2, shotBloom: -15, aiming: -6 },
];
const mediumModules: FieldPair = [
  ['Module Durability Increase', 'reinforcedInteriorModules'], ['Light-Alloy Mounting Points', 'betterFriction'],
  { enginePenalty: -50, ammoPenalty: -50, gunPenalty: -20, hull: -4, turret: -4 },
];
const mediumSight: FieldPair = [
  ['Suspension Arm Tuning', 'improvedChassisStability'], ['Improved Sight', 'improvedScope'],
  { moving: -3, hullBloom: -3, circle: 2 },
];
const mediumTurbo: FieldPair = [
  ['Turbocharger Tuning', 'improvedSpeedIndicatorBackwards'], ['Anti-Reflective Headlights Coating', 'improvedLightFilters'],
  { reverse: 2, tracks: 5, camo: -3 },
];
const assaultAim: FieldPair = [
  ['Advanced Durability Reinforcement', 'increasedThickness'], ['Advanced Aiming Improvement', 'improvedAimingHandling'],
  { hp: 2, aiming: -3 },
];
const assaultVision: FieldPair = [
  ['Additional Observation Devices', 'improvedObservationDevice'], ['Reinforced Joints', 'improvedEnginePower'],
  { view: 3, gunBloom: -2, engine: -3, ram: 8, impact: -8 },
];
const versatileOptics: FieldPair = [
  ['Heavy-Gauge Nozzles', 'improvedSpeedIndicator'], ['Sensitive Optics', 'improvedObservationDevice'],
  { forward: 2, view: -3 },
];
const versatileRollers: FieldPair = [
  ['Reinforced Support Rollers', 'improvedChassisDurability'], ['Lightweight Support Rollers', 'improvedSelfRepairingTracks'],
  { suspension: 30, tracks: -10, hull: -5 },
];
const sniperLoading: FieldPair = [
  ['Loading Mechanism Tuning', 'improvedGunBreech'], ['Aiming Mechanism Tuning', 'improvedScope'],
  { reload: -3, circle: 5 },
];
const sniperDrive: FieldPair = [
  ['PTO Tuning', 'improvedEnginePower'], ['Electric Aiming Drive', 'improvedAimingHandling'],
  { engine: 5, aiming: -5 },
];
const supportBreech: FieldPair = [
  ['Breech Tweaking', 'improvedGunBreech'], ['New Aiming Gears', 'improvedAimingHandling'],
  { reload: -5, aiming: -5, shotBloom: 15 },
];
const supportInjection: FieldPair = [
  ['Injection System Tuning', 'improvedSpeedIndicator'], ['Field of Vision Tuning', 'improvedObservationDevice'],
  { forward: 2, engine: 2, view: -3 },
];
const cooledModules: FieldPair = [
  ['Module Durability Increase', 'reinforcedInteriorModules'], ['Light-Alloy Mounting Points', 'betterFriction'],
  { enginePenalty: -50, gunPenalty: -50, hull: -4, turret: -4 },
];
const cooledBreech: FieldPair = [
  ['Breech Tweaking', 'improvedGunBreech'], ['New Aiming Gears', 'improvedAimingHandling'],
  { cooling: 5, aiming: -5, shotBloom: 15 },
];
const tdSuspension: FieldPair = [
  ['Reinforced Suspension', 'improvedChassisDurability'], ['Lightweight Suspension', 'betterFriction'],
  { suspension: 30, terrain: 15, hull: -5 },
];
const tdSight: FieldPair = [
  ['Aiming Gears Lapping', 'improvedAimingHandling'], ['Parallax Adjustment', 'improvedScope'],
  { aiming: 5, circle: 3 },
];
const tdVision: FieldPair = [
  ['Ejector Tuning', 'improvedMuzzleBreak'], ['Right-Angle Periscope', 'improvedObservationDevice'],
  { stealth: 6, view: -2 },
];
const assaultRack: FieldPair = [
  ['Passive Safety System', 'increasedThickness'], ['Ammo Rack Reconfiguration', 'improvedGunBreech'],
  { hp: 2, crew: 20, reload: 3 },
];
const assaultTracks: FieldPair = [
  ['Repairable Tracks', 'improvedSelfRepairingTracks'], ['Engine Compartment Tweaking', 'improvedSpeedIndicatorBackwards'],
  { tracks: 15, engine: 2, reverse: -2 },
];
const universalPaint: FieldPair = [
  ['Matte Paints', 'improvedCamouflage'], ['Additional Reverse Gear', 'improvedSpeedIndicatorBackwards'],
  { camo: 5, reverse: -2 },
];
const universalEngine: FieldPair = [
  ['Overhead Camshaft Engine', 'improvedSpeedIndicator'], ['Improved Gun Rammer', 'improvedGunBreech'],
  { forward: 4, reload: 2 },
];
const supportAiming: FieldPair = [
  ['New Aiming Gears', 'improvedAimingHandling'], ['Breech Tweaking', 'improvedGunBreech'],
  { aiming: 4, shotBloom: -15, reload: 3 },
];
const supportWeight: FieldPair = [
  ['General Weight Reduction', 'improvedSpeedIndicatorBackwards'], ['General Durability Increase', 'increasedThickness'],
  { reverse: 2, hp: -3 },
];
const tdDrive: FieldPair = [
  ['PTO Tuning', 'improvedEnginePower'], ['Electric Aiming Drive', 'improvedAimingHandling'],
  { engine: 4, aiming: -3 },
];
const lightValves: FieldPair = [
  ['Valves Tuning (Setup 1)', 'improvedEnginePower'], ['Valves Tuning (Setup 2)', 'improvedSpeedIndicator'],
  { engine: 3, forward: -2 },
];
const lightLoading: FieldPair = [
  ['Loading Mechanism Tuning', 'improvedGunBreech'], ['Aiming Mechanism Tuning', 'improvedScope'],
  { reload: -3, circle: 3 },
];
const lightProtection: FieldPair = [
  ['Reinforced Spalling Protection', 'improvedSpallingResistance'], ['Lightweight Spalling Protection', 'improvedSpeedIndicatorBackwards'],
  { he: -15, ram: -15, stun: -8, crew: 20, reverse: -3 },
];
const versatileEjector: FieldPair = [
  ['Ejector Tuning', 'improvedMuzzleBreak'], ['Power Supply Rewiring', 'improvedTurretTurningWheels'],
  { stealth: 7, aiming: -5, gunBloom: 7 },
];
const versatileRifling: FieldPair = [
  ['Improved Projectile Rifling', 'improvedProjectileRifling'], ['Sensitive Optics', 'increasedSensitivityOptics'],
  { minimum: 3, enemyMoving: 3, enemyBush: 3 },
];
const scoutFilters: FieldPair = [
  ['Anti-Reflective Headlights Coating', 'improvedLightFilters'], ['Periscope Electric Drive', 'improvedObservationDevice'],
  { camo: 2, view: -2 },
];
const scoutVision: FieldPair = [
  ['Panoramic Triplex', 'improvedReflexScopes'], ['Narrow-Angle Observation Device', 'improvedSharpnessVisor'],
  { enemyMoving: -3, enemyBush: 3 },
];
const lightAiming: FieldPair = [
  ['New Aiming Gears', 'improvedAimingHandling'], ['Periscope Electric Drive', 'improvedObservationDevice'],
  { aiming: 5, shotBloom: -15, view: -2 },
];
const lightDurability: FieldPair = [
  ['General Durability Increase', 'increasedThickness'], ['Anti-Reflective Headlights Coating', 'improvedLightFilters'],
  { hp: 2, modules: 20, camo: -2 },
];
const spgEngine: FieldPair = [
  ['Suspension Tweaking', 'improvedChassisStability'], ['Engine Tweaking', 'improvedEnginePower'],
  { moving: -4, engine: -3 },
];
const spgHunter: FieldPair = [
  ['Hunter S Suite', 'improvedSpeedIndicator'], ['Hunter C Suite', 'improvedMuzzleBreak'],
  { forward: 5, stealth: -7 },
];
const spgHydraulics: FieldPair = [
  ['Hydraulics Tuning (Setup 1)', 'improvedChassisStability'], ['Hydraulics Tuning (Setup 2)', 'improvedTurretRingStability'],
  { hullBloom: -5, gunBloom: 5 },
];
const spgWeight: FieldPair = [
  ['Survivability Increase', 'increasedThickness'], ['Weight Reduction', 'improvedAimingHandling'],
  { hp: 10, stun: -8, crew: 20, aiming: -2 },
];

export type Side = 'left' | 'right';
type Step = [pair: FieldPair, pick: Side, standard: Changes];
interface FieldTree {
  type: string;
  role: string;
  reason: string;
  steps: [Step, Step, Step, Step, Step];
}

// Steps II, IV, V, VII and VIII in garage order. Each standard bonus is
// independent of the optional pair at the same level.
export const fieldTrees = {
  HT_assault: {
    type: 'heavyTank', role: 'Assault Heavy Tank',
    reason: 'Close the distance and protect the modules you need to stay on the front line.',
    steps: [
      [heavySuspension, 'left', { hp: 1 }],
      [heavySight, 'left', { hp: 1 }],
      [heavyVision, 'right', { hp: 1 }],
      [assaultProtection, 'right', { hp: 1 }],
      [assaultModules, 'left', { hp: 1 }],
    ],
  },
  HT_break: {
    type: 'heavyTank', role: 'Breakthrough Heavy Tank',
    reason: 'Reach the first crossing early. Aim before exposing the hull to offset slower aiming.',
    steps: [
      [heavySuspension, 'left', { hp: 1 }],
      [heavySight, 'left', { hp: 1 }],
      [heavyVision, 'right', { hp: 1 }],
      [breakthroughPower, 'left', { engine: 1 }],
      [breakthroughPlatform, 'left', { engine: 1 }],
    ],
  },
  HT_universal: {
    type: 'heavyTank', role: 'Versatile Heavy Tank',
    reason: 'Reverse into cover quickly and keep the gun steady when peeking out.',
    steps: [
      [heavySuspension, 'left', { hp: 1 }],
      [heavySight, 'left', { hp: 1 }],
      [heavyVision, 'right', { hp: 1 }],
      [versatilePower, 'left', { aiming: 1 }],
      [versatileHull, 'right', { aiming: 1 }],
    ],
  },
  HT_support: {
    type: 'heavyTank', role: 'Support Heavy Tank',
    reason: 'Keep a fast reverse so you can pull back safely to reload.',
    steps: [
      [heavySuspension, 'left', { hp: 1 }],
      [heavySight, 'left', { hp: 1 }],
      [heavyVision, 'right', { hp: 1 }],
      [supportMobility, 'left', { moving: -1.5, hullBloom: -1.5 }],
      [supportGun, 'left', { moving: -1.5, hullBloom: -1.5 }],
    ],
  },
  MT_assault: {
    type: 'mediumTank', role: 'Assault Medium Tank',
    reason: 'Trade at close range. Faster track repairs help you get back behind a corner.',
    steps: [
      [mediumModules, 'left', { engine: 1 }],
      [mediumSight, 'left', { engine: 1 }],
      [mediumTurbo, 'left', { engine: 1 }],
      [assaultAim, 'left', { hp: 1 }],
      [assaultVision, 'right', { hp: 1 }],
    ],
  },
  MT_universal: {
    type: 'mediumTank', role: 'Versatile Medium Tank',
    reason: 'Use the smaller aiming circle from cover and reverse as soon as you fire.',
    steps: [
      [mediumModules, 'left', { engine: 1 }],
      [mediumSight, 'right', { engine: 1 }],
      [mediumTurbo, 'left', { engine: 1 }],
      [versatileOptics, 'right', { engine: 1 }],
      [versatileRollers, 'right', { engine: 1 }],
    ],
  },
  MT_sniper: {
    type: 'mediumTank', role: 'Sniper Medium Tank',
    reason: 'Give the gun time to settle. The tighter aim comes at the cost of dispersion on the move.',
    steps: [
      [mediumModules, 'left', { engine: 1 }],
      [mediumSight, 'right', { engine: 1 }],
      [mediumTurbo, 'right', { engine: 1 }],
      [sniperLoading, 'right', { moving: -1.5, hullBloom: -1.5 }],
      [sniperDrive, 'right', { moving: -1.5, hullBloom: -1.5 }],
    ],
  },
  MT_support: {
    type: 'mediumTank', role: 'Support Medium Tank',
    reason: 'Fire from concealment and let the sight settle between shots. Allow more time to reload.',
    steps: [
      [mediumModules, 'left', { engine: 1 }],
      [mediumSight, 'right', { engine: 1 }],
      [mediumTurbo, 'right', { engine: 1 }],
      [supportBreech, 'right', { camo: 1 }],
      [supportInjection, 'right', { camo: 1 }],
    ],
  },
  MT_support_temperatureGun: {
    type: 'mediumTank', role: 'Support Medium Tank',
    reason: 'Faster cooling helps sustain short bursts. Pause to aim before the next burst.',
    steps: [
      [cooledModules, 'left', { engine: 1 }],
      [mediumSight, 'right', { engine: 1 }],
      [mediumTurbo, 'right', { engine: 1 }],
      [cooledBreech, 'left', { camo: 1 }],
      [supportInjection, 'right', { camo: 1 }],
    ],
  },
  ATSPG_assault: {
    type: 'AT-SPG', role: 'Assault Tank Destroyer',
    reason: 'Keep the tracks working and reload sooner to hold a narrow approach.',
    steps: [
      [tdSuspension, 'left', { hullBloom: -1 }],
      [tdSight, 'right', { hullBloom: -1 }],
      [tdVision, 'right', { hullBloom: -1 }],
      [assaultRack, 'right', { hp: 1 }],
      [assaultTracks, 'left', { hp: 1 }],
    ],
  },
  ATSPG_universal: {
    type: 'AT-SPG', role: 'Versatile Tank Destroyer',
    reason: 'Use the extra reverse speed to leave a firing lane after a shot.',
    steps: [
      [tdSuspension, 'left', { hullBloom: -1 }],
      [tdSight, 'right', { hullBloom: -1 }],
      [tdVision, 'right', { hullBloom: -1 }],
      [universalPaint, 'right', { hull: 1.5 }],
      [universalEngine, 'left', { hull: 1.5 }],
    ],
  },
  ATSPG_support: {
    type: 'AT-SPG', role: 'Support Tank Destroyer',
    reason: 'Reduce dispersion after firing to land the next shot before your target finds cover.',
    steps: [
      [tdSuspension, 'left', { hullBloom: -1 }],
      [tdSight, 'right', { hullBloom: -1 }],
      [tdVision, 'left', { hullBloom: -1 }],
      [supportAiming, 'left', { hullBloom: -1.5 }],
      [supportWeight, 'left', { hullBloom: -1.5 }],
    ],
  },
  ATSPG_sniper: {
    type: 'AT-SPG', role: 'Sniper Tank Destroyer',
    reason: 'Use allied spotting to fire from a distance. Better accuracy costs some reload speed.',
    steps: [
      [tdSuspension, 'left', { hullBloom: -1 }],
      [tdSight, 'right', { hullBloom: -1 }],
      [tdVision, 'left', { hullBloom: -1 }],
      [sniperLoading, 'right', { camo: 1 }],
      [tdDrive, 'right', { camo: 1 }],
    ],
  },
  LT_universal: {
    type: 'lightTank', role: 'Versatile Light Tank',
    reason: 'Accelerate out of danger and watch for moving enemies along the flank.',
    steps: [
      [lightValves, 'left', { hullBloom: -1 }],
      [lightLoading, 'right', { tracks: 10 }],
      [lightProtection, 'right', { hull: 2 }],
      [versatileEjector, 'right', { hullBloom: -1 }],
      [versatileRifling, 'right', { stealth: 2.5 }],
    ],
  },
  LT_scout: {
    type: 'lightTank', role: 'Scout Light Tank',
    reason: 'Stay concealed and look through foliage for enemy scouts before you fire.',
    steps: [
      [lightValves, 'left', { hull: 2 }],
      [lightLoading, 'right', { moving: -1 }],
      [lightProtection, 'right', { suspension: 15 }],
      [scoutFilters, 'left', { stealth: 2.5 }],
      [scoutVision, 'right', { terrain: 3 }],
    ],
  },
  LT_support: {
    type: 'lightTank', role: 'Support Light Tank',
    reason: 'Use concealment to line up the first shot and improve accuracy between shots.',
    steps: [
      [lightValves, 'left', { hp: 2.5 }],
      [lightLoading, 'right', { engine: 1 }],
      [lightProtection, 'right', { turret: 1 }],
      [lightAiming, 'left', { shell: 2 }],
      [lightDurability, 'right', { suspension: 15 }],
    ],
  },
  SPG: {
    type: 'SPG', role: 'Self-Propelled Gun',
    reason: 'Move after firing and keep the hull still when switching targets within your gun arc.',
    steps: [
      [spgEngine, 'right', { gunBloom: -1 }],
      [spgHunter, 'left', { gunBloom: -1 }],
      [spgHydraulics, 'right', { gunBloom: -1 }],
      [lightLoading, 'right', { circle: -1 }],
      [spgWeight, 'right', { circle: -1 }],
    ],
  },
} satisfies Record<string, FieldTree>;

export type FieldRole = keyof typeof fieldTrees;
