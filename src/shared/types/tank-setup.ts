export const crewRoles = ['commander', 'gunner', 'driver', 'loader', 'radioman'] as const;
export type CrewRole = typeof crewRoles[number];
// Each seat starts with its main qualification. Two loaders are two separate seats.
export type CrewSeat = [CrewRole, ...CrewRole[]];

export const equipmentTypes = [
  'hardening', 'rammer', 'stabilizer', 'turbo', 'vents', 'aiming',
  'optics', 'vision', 'exhaust', 'binoculars', 'rotation', 'drive',
] as const;
export type Equipment = typeof equipmentTypes[number];

// WoT and Tomato.gg use the same device family IDs across equipment classes.
// Keep the twelve families used by the guides in sync with wg-vehicles.ts.
export const deviceIds: Record<Equipment, string> = {
  hardening: 'extraHealthReserve', rammer: 'rammer', stabilizer: 'aimingStabilizer',
  turbo: 'turbocharger', vents: 'improvedVentilation', aiming: 'improvedSights',
  optics: 'coatedOptics', vision: 'commandersView', exhaust: 'additionalInvisibilityDevice',
  binoculars: 'stereoscope', rotation: 'improvedRotationMechanism', drive: 'enhancedAimDrives',
};

// WG skill IDs stay the same when the player switches languages.
export const perkIds = {
  Repairs: 'repair', 'Brothers in Arms': 'brotherhood', Concealment: 'camouflage',
  Recon: 'commander_eagleEye', Emergency: 'commander_emergency', Practicality: 'commander_practical',
  'Sound Detection': 'commander_enemyShotPredictor', Coordination: 'commander_coordination',
  'Snap Shot': 'gunner_smoothTurret', 'Quick Aiming': 'gunner_quickAiming', Armorer: 'gunner_armorer',
  Deadeye: 'gunner_sniper', 'Designated Target': 'gunner_rancorous', Concentration: 'gunner_focus',
  'Smooth Ride': 'driver_smoothDriving', 'Off-Road Driving': 'driver_badRoadsKing',
  Engineer: 'driver_motorExpert', 'Clutch Braking': 'driver_virtuoso', 'Controlled Impact': 'driver_rammingMaster',
  'Situational Awareness': 'radioman_finder', 'Signal Interception': 'radioman_signalInterception',
  Jamming: 'radioman_interference', Firefighting: 'fireFighting',
  'Side by Side': 'radioman_sideBySide', 'Communications Expert': 'radioman_expert',
  Intuition: 'loader_intuition', 'Safe Stowage': 'loader_pedant', 'Adrenaline Rush': 'loader_desperado',
  'Ammo Tuning': 'loader_ammunitionImprove', 'Mag Mastery': 'loader_magMastery',
  'Perfect Charge': 'loader_perfectCharge', 'Second Chance': 'loader_secondChance', 'Close Combat': 'loader_melee',
};
export type Perk = keyof typeof perkIds;
export type SetupIcons = Partial<Record<Equipment | Perk | CrewRole, string>>;

// WoT pair modification image IDs and the local symbols to use without the game.
export const fieldIconFallbacks = {
  additionalGrousers: 'Off-Road Driving',
  betterFriction: 'Clutch Braking',
  improvedAimingHandling: 'Quick Aiming',
  improvedCamouflage: 'Concealment',
  improvedChassisDurability: 'hardening',
  improvedChassisStability: 'stabilizer',
  improvedEnginePower: 'turbo',
  improvedGunBreech: 'rammer',
  improvedLightFilters: 'Concealment',
  improvedMuzzleBreak: 'exhaust',
  improvedObservationDevice: 'optics',
  improvedProjectileRifling: 'Ammo Tuning',
  improvedReflexScopes: 'binoculars',
  improvedScope: 'aiming',
  improvedSelfRepairingTracks: 'Repairs',
  improvedSharpnessVisor: 'vision',
  improvedSpallingResistance: 'Safe Stowage',
  improvedSpeedIndicator: 'drive',
  improvedSpeedIndicatorBackwards: 'Smooth Ride',
  improvedTurretRingStability: 'gunner',
  improvedTurretTurningWheels: 'rotation',
  increasedSensitivityOptics: 'vision',
  increasedThickness: 'hardening',
  reinforcedInteriorModules: 'Safe Stowage',
} as const satisfies Record<string, Equipment | Perk | CrewRole>;
export type FieldIcon = keyof typeof fieldIconFallbacks;
export type FieldIcons = Partial<Record<FieldIcon | `${FieldIcon}_disabled`, string>>;

/** Public vehicle compatibility, independent of the player's installed loadout. */
export interface TankSetup {
  crew?: CrewSeat[];
  equipment?: Equipment[];
}
