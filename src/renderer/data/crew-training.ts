import type { CrewRole, Perk } from '../../shared/types/tank-setup';

type Group = 'Brothers in Arms' | 'Concealment' | 'Repairs';
type Individual = Exclude<Perk, Group>;
type Three = [Individual, Individual, Individual];

// Garage statistics show trained perks, not the order in which they were learned.
// Share the opening across seats. Extra roles use only the first three individual perks.
export type Training = { priority: string } & (
  | ({ shared: [Group, Group] } & Record<CrewRole, [...Three, Individual]>)
  | ({ shared: [Group, Group, Group] } & Record<CrewRole, Three>)
);

const heavy = {
  priority: 'Train Repairs first to get back into cover before the next shot.',
  shared: ['Repairs', 'Brothers in Arms'],
  commander: ['Recon', 'Emergency', 'Coordination', 'Practicality'],
  gunner: ['Snap Shot', 'Deadeye', 'Quick Aiming', 'Armorer'],
  driver: ['Smooth Ride', 'Off-Road Driving', 'Clutch Braking', 'Engineer'],
  loader: ['Intuition', 'Safe Stowage', 'Ammo Tuning', 'Adrenaline Rush'],
  radioman: ['Situational Awareness', 'Firefighting', 'Side by Side', 'Signal Interception'],
} satisfies Training;

const magazine = {
  ...heavy,
  priority: 'Repair the tracks quickly to withdraw after a burst. Mag Mastery shortens the next magazine reload.',
  loader: ['Mag Mastery', 'Intuition', 'Ammo Tuning', 'Safe Stowage'],
} satisfies Training;

const medium = {
  priority: 'Get the tracks back up first. Train Concealment before working on shooting on the move.',
  shared: ['Repairs', 'Brothers in Arms', 'Concealment'],
  commander: ['Recon', 'Emergency', 'Coordination'],
  gunner: ['Snap Shot', 'Deadeye', 'Quick Aiming'],
  driver: ['Smooth Ride', 'Off-Road Driving', 'Engineer'],
  loader: ['Intuition', 'Safe Stowage', 'Ammo Tuning'],
  radioman: ['Situational Awareness', 'Firefighting', 'Side by Side'],
} satisfies Training;

const support = {
  ...medium,
  priority: 'Start with Concealment. Take Repairs third so you can pull back if spotted and tracked.',
  shared: ['Concealment', 'Brothers in Arms', 'Repairs'],
  commander: ['Recon', 'Coordination', 'Emergency'],
  loader: ['Intuition', 'Ammo Tuning', 'Safe Stowage'],
  radioman: ['Situational Awareness', 'Firefighting', 'Signal Interception'],
} satisfies Training;

const scout = {
  ...support,
  priority: 'Train Concealment across the crew. Prioritize Situational Awareness on the radio operator for view range.',
  gunner: ['Designated Target', 'Snap Shot', 'Deadeye'],
  driver: ['Smooth Ride', 'Off-Road Driving', 'Clutch Braking'],
  loader: ['Intuition', 'Ammo Tuning', 'Perfect Charge'],
  radioman: ['Situational Awareness', 'Communications Expert', 'Jamming'],
} satisfies Training;

const assault = {
  ...heavy,
  priority: 'After Repairs, prioritize hull traverse on the driver and module damage on the gunner.',
  gunner: ['Deadeye', 'Snap Shot', 'Armorer', 'Quick Aiming'],
  driver: ['Clutch Braking', 'Off-Road Driving', 'Smooth Ride', 'Engineer'],
  loader: ['Intuition', 'Ammo Tuning', 'Safe Stowage', 'Adrenaline Rush'],
} satisfies Training;

const ambush = {
  ...support,
  priority: 'Stay hidden on the way into position, then improve stationary accuracy and view range.',
  gunner: ['Snap Shot', 'Deadeye', 'Concentration'],
  driver: ['Smooth Ride', 'Off-Road Driving', 'Clutch Braking'],
  loader: ['Intuition', 'Ammo Tuning', 'Perfect Charge'],
  radioman: ['Situational Awareness', 'Firefighting', 'Jamming'],
} satisfies Training;

const artillery = {
  priority: 'Start with Brothers in Arms and Concealment. Use Perfect Charge for faster shells and Concentration when stationary.',
  shared: ['Brothers in Arms', 'Concealment'],
  commander: ['Sound Detection', 'Recon', 'Coordination', 'Practicality'],
  gunner: ['Concentration', 'Snap Shot', 'Quick Aiming', 'Armorer'],
  driver: ['Clutch Braking', 'Off-Road Driving', 'Smooth Ride', 'Engineer'],
  loader: ['Perfect Charge', 'Intuition', 'Ammo Tuning', 'Adrenaline Rush'],
  radioman: ['Communications Expert', 'Situational Awareness', 'Jamming', 'Signal Interception'],
} satisfies Training;

export const plans = {
  heavy, magazine, medium, support, scout, assault, ambush, artillery,
  fastHeavy: {
    ...heavy,
    priority: 'Repair tracks first. Controlled Impact helps when closing the distance to ram.',
    driver: ['Smooth Ride', 'Off-Road Driving', 'Controlled Impact', 'Clutch Braking'],
    loader: ['Intuition', 'Safe Stowage', 'Ammo Tuning', 'Close Combat'],
  },
  superHeavy: {
    ...heavy,
    driver: ['Smooth Ride', 'Off-Road Driving', 'Engineer', 'Clutch Braking'],
    loader: ['Intuition', 'Ammo Tuning', 'Safe Stowage', 'Adrenaline Rush'],
  },
  amx50: {
    ...magazine,
    driver: ['Smooth Ride', 'Off-Road Driving', 'Controlled Impact', 'Engineer'],
  },
  cs63: {
    ...medium,
    driver: ['Smooth Ride', 'Off-Road Driving', 'Controlled Impact'],
    loader: ['Intuition', 'Ammo Tuning', 'Safe Stowage'],
  },
  t3485: {
    ...medium,
    driver: ['Smooth Ride', 'Off-Road Driving', 'Clutch Braking'],
    radioman: ['Situational Awareness', 'Firefighting', 'Signal Interception'],
  },
  progetto: {
    ...support,
    loader: ['Ammo Tuning', 'Intuition', 'Safe Stowage'],
    driver: ['Smooth Ride', 'Off-Road Driving', 'Clutch Braking'],
  },
  tvp: {
    ...support,
    loader: ['Intuition', 'Ammo Tuning', 'Mag Mastery'],
  },
  bourrasque: {
    ...support,
    priority: 'Take Repairs third for both play styles. The gunner trains Intuition in parallel as the loader.',
    driver: ['Smooth Ride', 'Off-Road Driving', 'Clutch Braking'],
    loader: ['Intuition', 'Ammo Tuning', 'Perfect Charge'],
  },
  elc: {
    ...scout,
    driver: ['Off-Road Driving', 'Smooth Ride', 'Clutch Braking'],
  },
  ebr: {
    ...scout,
    driver: ['Smooth Ride', 'Off-Road Driving', 'Controlled Impact'],
    radioman: ['Situational Awareness', 'Communications Expert', 'Firefighting'],
  },
  t100: {
    ...scout,
    driver: ['Smooth Ride', 'Off-Road Driving', 'Engineer'],
  },
  type64: {
    ...scout,
    loader: ['Intuition', 'Safe Stowage', 'Ammo Tuning'],
    radioman: ['Situational Awareness', 'Communications Expert', 'Firefighting'],
  },
  tortoise: {
    ...assault,
    loader: ['Intuition', 'Ammo Tuning', 'Adrenaline Rush', 'Close Combat'],
  },
  strv: {
    ...ambush,
    priority: 'Train Clutch Braking for hull traverse. The driver also trains gunner perks for stationary fire.',
    driver: ['Clutch Braking', 'Engineer', 'Off-Road Driving'],
    gunner: ['Deadeye', 'Concentration', 'Armorer'],
  },
  fv4005: {
    ...medium,
    priority: 'Repair tracks first to reverse after firing. Follow up with aiming speed and shell velocity.',
    commander: ['Recon', 'Coordination', 'Emergency'],
    gunner: ['Snap Shot', 'Quick Aiming', 'Concentration'],
    loader: ['Intuition', 'Ammo Tuning', 'Perfect Charge'],
    radioman: ['Situational Awareness', 'Firefighting', 'Signal Interception'],
  },
  t92: {
    ...artillery,
    loader: ['Perfect Charge', 'Ammo Tuning', 'Intuition', 'Second Chance'],
    radioman: ['Situational Awareness', 'Communications Expert', 'Jamming', 'Signal Interception'],
  },
} satisfies Record<string, Training>;
