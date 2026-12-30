export const crewRoles = ['commander', 'gunner', 'driver', 'loader', 'radioman'] as const;
export type CrewRole = typeof crewRoles[number];
// Each seat starts with its main qualification. Two loaders are two separate seats.
export type CrewSeat = [CrewRole, ...CrewRole[]];

export const equipmentTypes = [
  'hardening', 'rammer', 'stabilizer', 'turbo', 'vents', 'aiming',
  'optics', 'vision', 'exhaust', 'binoculars', 'rotation', 'drive',
] as const;
export type Equipment = typeof equipmentTypes[number];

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
export type SetupIcons = Partial<Record<Equipment | Perk, string>>;

/** Public vehicle compatibility, independent of the player's installed loadout. */
export interface TankSetup {
  crew?: CrewSeat[];
  equipment?: Equipment[];
}
