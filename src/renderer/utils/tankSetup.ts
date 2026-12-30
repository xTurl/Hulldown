import type { CrewRole, CrewSeat, Equipment, Perk, TankSetup } from '../../shared/types/tank-setup';
import { plans, type Training } from '../data/crew-training';
import { tankGuides, type Build } from '../data/tank-setups';

export const equipmentNames: Record<Equipment, string> = {
  hardening: 'Improved Hardening', rammer: 'Gun Rammer', stabilizer: 'Vertical Stabilizer',
  turbo: 'Turbocharger', vents: 'Improved Ventilation', aiming: 'Improved Aiming',
  optics: 'Coated Optics', vision: 'Commander’s Vision System', exhaust: 'Low Noise Exhaust System',
  binoculars: 'Binocular Telescope', rotation: 'Improved Rotation Mechanism', drive: 'Enhanced Gun Laying Drive',
};

export const roleNames: Record<CrewRole, string> = {
  commander: 'Commander', gunner: 'Gunner', driver: 'Driver', loader: 'Loader', radioman: 'Radio Operator',
};

// Keep unaudited class suggestions separate from the 30 reviewed vehicles.
type Style = 'frontline' | 'flexible' | 'scout' | 'support' | 'artillery';
const priorities: Record<Style, string> = {
  frontline: 'Train Repairs first to get back into cover before the next shot.',
  flexible: 'Start with track repairs, then improve view range and accuracy on the move.',
  support: 'Stay hidden on the way into position, then improve stationary accuracy and view range.',
  scout: 'Start with Concealment, then improve view range and accuracy on the move.',
  artillery: 'Train Brothers in Arms together, then improve stationary accuracy and relocation speed.',
};

function classTraining(style: Style) {
  const close = style === 'frontline' || style === 'flexible';
  const shared: Perk[] = style === 'artillery' ? ['Brothers in Arms', 'Concealment']
    : [close ? 'Repairs' : 'Concealment', 'Brothers in Arms'];
  const perks: Record<CrewRole, Perk[]> = {
    commander: ['Recon', 'Emergency', 'Practicality', 'Sound Detection'],
    gunner: ['Snap Shot', 'Quick Aiming', 'Armorer', 'Deadeye'],
    driver: ['Smooth Ride', 'Off-Road Driving', 'Engineer', 'Clutch Braking'],
    radioman: ['Situational Awareness', 'Signal Interception', 'Jamming', 'Firefighting'],
    loader: ['Intuition', 'Safe Stowage', 'Adrenaline Rush', 'Ammo Tuning'],
  };
  if (style === 'scout')
    perks.gunner = ['Designated Target', 'Snap Shot', 'Quick Aiming', 'Armorer'];
  if (style === 'frontline')
    perks.driver = ['Off-Road Driving', 'Engineer', 'Clutch Braking', 'Smooth Ride'];
  if (style === 'support' || style === 'artillery') {
    perks.gunner = ['Concentration', 'Quick Aiming', 'Armorer', 'Designated Target'];
    perks.driver = ['Off-Road Driving', 'Clutch Braking', 'Engineer', 'Smooth Ride'];
    perks.loader = ['Intuition', 'Perfect Charge', 'Ammo Tuning', 'Safe Stowage'];
  }
  if (style === 'artillery') {
    perks.commander = ['Sound Detection', 'Practicality', 'Recon', 'Emergency'];
    perks.loader = ['Intuition', 'Safe Stowage', 'Adrenaline Rush', 'Second Chance'];
  }

  for (const choices of Object.values(perks)) {
    if (style === 'flexible') choices[3] = 'Concealment';
    if (style === 'scout') choices[3] = 'Repairs';
  }
  return { shared, ...perks, priority: priorities[style] };
}

function trainingPlan(seats: CrewSeat[], plan: Training | ReturnType<typeof classTraining>) {
  return seats.map(([role, ...extra], index) => {
    const order = [...plan.shared, ...plan[role]];
    const repeated = seats.some(([main], i) => main === role && i !== index);
    const number = repeated ? seats.slice(0, index + 1).filter(([main]) => main === role).length : null;
    return {
      role, number, order,
      // Extra qualifications train in parallel, with no group perks in their three slots.
      bonus: extra.map(job => ({ role: job, order: plan[job].slice(0, 3) })),
    };
  });
}

export const equipmentEffects: Record<Equipment, string> = {
  hardening: 'Use hardening for extra HP and faster track repairs when you expect to trade shots.',
  rammer: 'Fit a rammer to reload sooner when you can keep firing at the same target.',
  stabilizer: 'A stabilizer limits dispersion on the move and when turning the turret.',
  turbo: 'Use a turbo to reach key positions sooner and reverse into cover faster.',
  vents: 'Vents improve crew efficiency across several tasks, including aiming and reloading.',
  aiming: 'A smaller aiming circle helps when shooting at small targets from a distance.',
  optics: 'Choose optics to extend view range even while moving.',
  vision: 'Use the vision system to spot moving enemies or vehicles behind foliage.',
  exhaust: 'An exhaust system improves concealment both on the move and at rest.',
  binoculars: 'Binoculars extend view range when you stay still to watch a firing lane.',
  rotation: 'Faster traverse helps you follow a target moving across your sights.',
  drive: 'A gun laying drive shortens the time you need to aim after switching targets.',
};

// Rank standard equipment by class. A missing rammer alone does not prove a magazine.
const classProfiles: Record<string, { style: Style; primary: Equipment[]; alternative: Equipment[] }> = {
  heavyTank: {
    style: 'frontline',
    primary: ['hardening', 'rammer', 'stabilizer', 'vents', 'rotation', 'aiming', 'drive', 'turbo', 'optics'],
    alternative: ['turbo', 'hardening', 'rammer', 'stabilizer', 'vents'],
  },
  mediumTank: {
    style: 'flexible',
    primary: ['vents', 'rammer', 'stabilizer', 'aiming', 'rotation', 'drive', 'turbo', 'hardening', 'optics', 'exhaust'],
    alternative: ['optics', 'rammer', 'stabilizer', 'vents', 'aiming', 'turbo'],
  },
  lightTank: {
    style: 'scout',
    primary: ['vision', 'optics', 'exhaust', 'vents', 'rammer', 'turbo', 'stabilizer', 'aiming', 'drive', 'hardening'],
    alternative: ['optics', 'stabilizer', 'rammer', 'vents', 'rotation', 'aiming', 'turbo'],
  },
  'AT-SPG': {
    style: 'support',
    primary: ['rammer', 'aiming', 'rotation', 'vents', 'drive', 'binoculars', 'exhaust', 'turbo', 'hardening'],
    alternative: ['turbo', 'rammer', 'rotation', 'aiming', 'vents', 'drive'],
  },
  SPG: {
    style: 'artillery',
    primary: ['rammer', 'drive', 'rotation', 'vents', 'turbo', 'exhaust'],
    alternative: ['turbo', 'rammer', 'drive', 'vents', 'exhaust'],
  },
};

function classBuilds(profile: typeof classProfiles[string], allowed: Equipment[], tier: number): Build[] {
  if (!Number.isInteger(tier) || tier < 2 || tier > 11) return [];
  const slots = Math.min(tier - 1, 3);
  const preferred = profile.primary.filter(item => allowed.includes(item));
  const first = preferred.slice(0, slots);
  if (first.length < slots) return [];
  const builds = [{ items: first, reason: equipmentEffects[first[0]] }];
  // Put the first meaningful change ahead of shared items, even with just one or two slots.
  const options = [...new Set([...profile.alternative.filter(item => allowed.includes(item)), ...preferred])];
  const change = options.find(item => !first.includes(item));
  if (change) {
    const second = [change, ...options.filter(item => item !== change)].slice(0, slots);
    builds.push({ items: second, reason: equipmentEffects[change] });
  }
  return builds;
}

export function tankSetup(id: number, type?: string, tier?: number, setup?: TankSetup) {
  const guide = tankGuides[id];
  const profile = type && Object.hasOwn(classProfiles, type) ? classProfiles[type] : undefined;
  const plan = guide ? plans[guide.plan] : profile && classTraining(profile.style);
  const seats = setup?.crew ?? guide?.crew;
  const tailored = guide?.builds.filter(build => build.items.every(item => setup?.equipment?.includes(item) ?? true));
  const builds: Build[] = tailored?.length ? tailored
    : profile && setup?.equipment && tier ? classBuilds(profile, setup.equipment, tier) : [];
  const crew = seats && plan ? trainingPlan(seats, plan) : [];
  return {
    builds, crew, priority: plan?.priority,
    sampleSize: tailored?.length ? guide?.sampleSize : undefined,
    byClass: !guide || (!tailored?.length && builds.length > 0),
    noSlots: tier === 1,
  };
}
