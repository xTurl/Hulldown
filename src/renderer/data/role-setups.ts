import type { Equipment } from '../../shared/types/tank-setup';
import type { plans } from './crew-training';
import type { FieldRole } from './field-modifications';

// Priorities for Random Battles. Filter each list by the vehicle's actual
// mounting permissions before filling slots. The second list changes tactics.
export interface EquipmentPriorities {
  primary: Equipment[];
  alternative: Equipment[];
  reason?: string;
}

interface RoleSetup extends EquipmentPriorities {
  plan: keyof typeof plans;
  reason: string;
}

export const roleSetups: Record<FieldRole, RoleSetup> = {
  HT_assault: {
    plan: 'superHeavy',
    primary: ['hardening', 'rammer', 'stabilizer', 'vents', 'rotation'],
    alternative: ['turbo', 'hardening', 'rammer', 'stabilizer', 'rotation'],
    reason: 'Hold a corner and trade at close range. Keep enough HP to take the first hit for your allies.',
  },
  HT_break: {
    plan: 'heavy',
    primary: ['hardening', 'rammer', 'turbo', 'stabilizer', 'rotation'],
    alternative: ['stabilizer', 'hardening', 'rammer', 'vents', 'rotation'],
    reason: 'Reach the first crossing early and keep pushing after a hit to the tracks.',
  },
  HT_universal: {
    plan: 'heavy',
    primary: ['hardening', 'rammer', 'stabilizer', 'vents', 'rotation'],
    alternative: ['turbo', 'rammer', 'stabilizer', 'hardening', 'rotation'],
    reason: 'Trade from cover and take short shots as you pull out and turn the turret.',
  },
  HT_support: {
    plan: 'heavy',
    primary: ['stabilizer', 'rammer', 'vents', 'aiming', 'rotation'],
    alternative: ['hardening', 'stabilizer', 'rammer', 'turbo', 'vents'],
    reason: 'Let an ally draw the shot, then use the opening to fire accurately from the second line.',
  },
  MT_assault: {
    plan: 'medium',
    primary: ['hardening', 'rammer', 'stabilizer', 'vents', 'rotation'],
    alternative: ['turbo', 'rammer', 'stabilizer', 'vents', 'rotation'],
    reason: 'Fight beside the heavies and save enough HP to finish isolated targets later.',
  },
  MT_universal: {
    plan: 'medium',
    primary: ['vents', 'rammer', 'stabilizer', 'aiming', 'rotation'],
    alternative: ['optics', 'rammer', 'stabilizer', 'vents', 'aiming'],
    reason: 'Switch between flanks and take quick shots when an enemy crosses your sights.',
  },
  MT_sniper: {
    plan: 'ambush',
    primary: ['aiming', 'rammer', 'vents', 'stabilizer', 'rotation'],
    alternative: ['optics', 'rammer', 'stabilizer', 'aiming', 'vents'],
    reason: 'Aim for weak spots at long range while allies keep the target visible.',
  },
  MT_support: {
    plan: 'support',
    primary: ['stabilizer', 'vents', 'rammer', 'aiming', 'rotation'],
    alternative: ['optics', 'stabilizer', 'rammer', 'vents', 'aiming'],
    reason: 'Fire from the flank, then pull back to reload before the enemy turns toward you.',
  },
  MT_support_temperatureGun: {
    plan: 'support',
    primary: ['stabilizer', 'aiming', 'vents', 'rotation'],
    alternative: ['turbo', 'stabilizer', 'vents', 'aiming'],
    reason: 'Keep short bursts on target and move back into cover while the gun cools.',
  },
  ATSPG_assault: {
    plan: 'assault',
    primary: ['hardening', 'rammer', 'rotation', 'turbo', 'vents'],
    alternative: ['turbo', 'hardening', 'rammer', 'aiming', 'rotation'],
    reason: 'Keep your front toward the enemy and repair the tracks before a faster tank can circle you.',
  },
  ATSPG_universal: {
    plan: 'medium',
    primary: ['rammer', 'rotation', 'aiming', 'vents', 'drive'],
    alternative: ['turbo', 'rammer', 'hardening', 'rotation', 'aiming'],
    reason: 'Cover a crossing and follow moving targets as they pass through your firing lane.',
  },
  ATSPG_support: {
    plan: 'ambush',
    primary: ['aiming', 'rammer', 'rotation', 'vents', 'drive'],
    alternative: ['turbo', 'rammer', 'aiming', 'rotation', 'hardening'],
    reason: 'Pre-aim at a gap behind your front line and take a fully aimed shot before changing position.',
  },
  ATSPG_sniper: {
    plan: 'ambush',
    primary: ['aiming', 'rammer', 'vents', 'rotation', 'drive'],
    alternative: ['binoculars', 'rammer', 'aiming', 'exhaust', 'rotation'],
    reason: 'Use a distant bush and let a scout spot for you so you can focus on accurate fire.',
  },
  LT_scout: {
    plan: 'scout',
    primary: ['vision', 'optics', 'exhaust', 'vents', 'stabilizer'],
    alternative: ['stabilizer', 'optics', 'rammer', 'vents', 'exhaust'],
    reason: 'Stay hidden on the approach and spot enemies before they reach the next bush.',
  },
  LT_universal: {
    plan: 'scout',
    primary: ['vision', 'optics', 'exhaust', 'vents', 'stabilizer'],
    alternative: ['rammer', 'stabilizer', 'optics', 'vents', 'exhaust'],
    reason: 'Keep enemies lit on open maps and preserve your HP for a late scouting run.',
  },
  LT_support: {
    plan: 'scout',
    primary: ['optics', 'stabilizer', 'rammer', 'vents', 'aiming'],
    alternative: ['exhaust', 'optics', 'vision', 'vents', 'stabilizer'],
    reason: 'Spot on the move and fire into exposed sides when you can retreat safely.',
  },
  SPG: {
    plan: 'artillery',
    primary: ['rammer', 'drive', 'rotation', 'vents', 'exhaust'],
    alternative: ['turbo', 'rammer', 'drive', 'rotation', 'vents'],
    reason: 'Cover a wide lane and settle the aiming circle quickly after switching targets.',
  },
};

export const slowSetup: EquipmentPriorities = {
  primary: ['hardening', 'turbo', 'rammer', 'stabilizer', 'rotation'],
  alternative: ['stabilizer', 'rammer', 'hardening', 'rotation', 'vents', 'aiming'],
  reason: 'Use the extra speed to reach the fight on time and reverse behind cover after firing.',
};
