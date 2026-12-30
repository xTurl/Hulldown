import type { CrewSeat, Equipment } from '../../shared/types/tank-setup';
import type { plans } from './crew-training';

export interface Build {
  items: Equipment[];
  reason: string;
  sample?: { rank: number; battles: number; damage: number; assist: number };
}

interface Guide {
  name: string;
  plan: keyof typeof plans;
  sampleSize: number;
  crew: CrewSeat[];
  builds: [ReviewedBuild, ReviewedBuild];
}

type ReviewedBuild = Required<Build>;

// One-time review of Tomato.gg EU Loadout Analytics. Rank is by usage for that tank.
// Keep each observation with its exact set of device families, even if WG filters out a set.
export const guideVersion = '2.4.2';
export const guideReviewDate = '2026-12-30';
export const tankGuides: Partial<Record<number, Guide>> = {
  7169: {
    name: 'IS-7', plan: 'fastHeavy', sampleSize: 500000,
    crew: [['commander'], ['gunner'], ['driver'], ['loader', 'radioman'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 1, battles: 122334, damage: 2381, assist: 592 },
        reason: 'Take the turbo if you need to reach a distant crossing early.',
      },
      {
        items: ['hardening', 'rammer', 'stabilizer'], sample: { rank: 2, battles: 64417, damage: 2260, assist: 521 },
        reason: 'The stabilizer keeps the gun steady when peeking over a ridge.',
      },
    ],
  },
  3473: {
    name: '60TP Lewandowskiego', plan: 'heavy', sampleSize: 189074,
    crew: [['commander', 'radioman'], ['driver'], ['gunner'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'stabilizer'], sample: { rank: 1, battles: 50620, damage: 2498, assist: 452 },
        reason: 'Reduce dispersion when pulling out to fire on city corners.',
      },
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 2, battles: 14555, damage: 2422, assist: 471 },
        reason: 'On open maps, take a turbo to reach cover and reverse out after a shot.',
      },
    ],
  },
  6929: {
    name: 'Maus', plan: 'superHeavy', sampleSize: 383162,
    crew: [['commander'], ['radioman'], ['driver'], ['gunner'], ['loader'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 1, battles: 200740, damage: 2298, assist: 519 },
        reason: 'The turbo helps you reach the fight and reverse into cover.',
      },
      {
        items: ['hardening', 'rammer', 'stabilizer'], sample: { rank: 7, battles: 5038, damage: 1973, assist: 479 },
        reason: 'On a single corner, reduce dispersion when turning the turret to fire.',
      },
    ],
  },
  9489: {
    name: 'E 100', plan: 'superHeavy', sampleSize: 263518,
    crew: [['commander'], ['gunner'], ['driver'], ['radioman'], ['loader'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 1, battles: 80905, damage: 2579, assist: 483 },
        reason: 'On large maps, reach the front line sooner.',
      },
      {
        items: ['hardening', 'rammer', 'stabilizer'], sample: { rank: 2, battles: 42407, damage: 2536, assist: 469 },
        reason: 'In town, stabilize the gun as you turn the turret back towards the enemy.',
      },
    ],
  },
  6209: {
    name: 'AMX 50 B', plan: 'amx50', sampleSize: 500000,
    crew: [['commander'], ['gunner', 'loader'], ['driver'], ['radioman']],
    builds: [
      {
        items: ['hardening', 'stabilizer', 'vents'], sample: { rank: 1, battles: 116058, damage: 2827, assist: 409 },
        reason: 'Vents help reload the magazine. Hardening buys time to withdraw after the burst.',
      },
      {
        items: ['hardening', 'stabilizer', 'turbo'], sample: { rank: 2, battles: 69787, damage: 3012, assist: 432 },
        reason: 'Keep hardening and take a turbo for quick bursts from different flanks.',
      },
    ],
  },
  51057: {
    name: 'Škoda T 56', plan: 'magazine', sampleSize: 286390,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['hardening', 'stabilizer', 'turbo'], sample: { rank: 1, battles: 59814, damage: 2073, assist: 318 },
        reason: 'Use the turbo to reverse into cover after the second shot.',
      },
      {
        items: ['hardening', 'stabilizer', 'aiming'], sample: { rank: 8, battles: 7369, damage: 1912, assist: 298 },
        reason: 'Trade the turbo for a smaller aiming circle if you can aim both shots from cover.',
      },
    ],
  },
  5377: {
    name: 'IS-3', plan: 'heavy', sampleSize: 162131,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'stabilizer'], sample: { rank: 1, battles: 48812, damage: 1521, assist: 317 },
        reason: 'The stabilizer helps you fire quickly after leaving cover.',
      },
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 2, battles: 12274, damage: 1429, assist: 326 },
        reason: 'Use the turbo to close the gap if you prefer to fight at short range.',
      },
    ],
  },
  22017: {
    name: 'Object 277', plan: 'fastHeavy', sampleSize: 169067,
    crew: [['commander', 'radioman'], ['driver'], ['gunner'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'stabilizer'], sample: { rank: 1, battles: 50990, damage: 2642, assist: 538 },
        reason: 'Use the stabilizer to fire sooner after braking on a corner.',
      },
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 2, battles: 25349, damage: 2506, assist: 590 },
        reason: 'Take the turbo to contest an important crossing early.',
      },
    ],
  },
  10785: {
    name: 'T110E5', plan: 'heavy', sampleSize: 435528,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 1, battles: 134360, damage: 2482, assist: 504 },
        reason: 'A turbo helps you take the ridge first and pull the cupola back out of sight.',
      },
      {
        items: ['turbo', 'rammer', 'stabilizer'], sample: { rank: 8, battles: 12389, damage: 2696, assist: 513 },
        reason: 'For quick peeks, keep the turbo and swap hardening for a stabilizer.',
      },
    ],
  },
  15697: {
    name: 'Super Conqueror', plan: 'heavy', sampleSize: 137819,
    crew: [['commander'], ['driver'], ['gunner'], ['loader', 'radioman']],
    builds: [
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 1, battles: 59586, damage: 2645, assist: 530 },
        reason: 'Use the turbo to climb into position on rolling terrain.',
      },
      {
        items: ['hardening', 'rammer', 'stabilizer'], sample: { rank: 7, battles: 3971, damage: 2202, assist: 475 },
        reason: 'For repeated peeks over the same ridge, prioritize stabilization.',
      },
    ],
  },
  14609: {
    name: 'Leopard 1', plan: 'support', sampleSize: 500000,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['vents', 'rammer', 'stabilizer'], sample: { rank: 1, battles: 127669, damage: 2375, assist: 525 },
        reason: 'Use the stabilizer for quick shots while moving from cover to cover.',
      },
      {
        items: ['vents', 'rammer', 'aiming'], sample: { rank: 2, battles: 62319, damage: 2287, assist: 511 },
        reason: 'Tighten your fully aimed shots when firing from a distance.',
      },
    ],
  },
  16897: {
    name: 'Object 140', plan: 'medium', sampleSize: 390289,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['vents', 'rammer', 'stabilizer'], sample: { rank: 1, battles: 106723, damage: 2305, assist: 635 },
        reason: 'Vents improve crew performance for sustained fire.',
      },
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 5, battles: 16844, damage: 2520, assist: 673 },
        reason: 'For a push with the heavies, trade vents and stabilization for HP and mobility.',
      },
    ],
  },
  5265: {
    name: 'CS-63', plan: 'cs63', sampleSize: 386684,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['turbo', 'rammer', 'stabilizer'], sample: { rank: 2, battles: 63706, damage: 2350, assist: 645 },
        reason: 'Use the turbo to race to the first ridge.',
      },
      {
        items: ['turbo', 'rammer', 'hardening'], sample: { rank: 3, battles: 37731, damage: 2424, assist: 689 },
        reason: 'If you expect to trade shots on the ridge, keep the turbo and take hardening.',
      },
    ],
  },
  2561: {
    name: 'T-34-85', plan: 't3485', sampleSize: 84498,
    crew: [['commander'], ['gunner'], ['radioman'], ['driver'], ['loader']],
    builds: [
      {
        items: ['vents', 'rammer', 'optics'], sample: { rank: 1, battles: 31908, damage: 992, assist: 336 },
        reason: 'Optics help you spot your own targets.',
      },
      {
        items: ['vents', 'rammer', 'aiming'], sample: { rank: 2, battles: 3431, damage: 979, assist: 281 },
        reason: 'With allies spotting, trade optics for a smaller aiming circle at range.',
      },
    ],
  },
  51361: {
    name: 'Progetto M35 mod. 46', plan: 'progetto', sampleSize: 401083,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['vents', 'stabilizer', 'optics'], sample: { rank: 1, battles: 85926, damage: 1567, assist: 487 },
        reason: 'Keep view range for playing independently late in the battle.',
      },
      {
        items: ['vents', 'stabilizer', 'aiming'], sample: { rank: 2, battles: 45182, damage: 1655, assist: 393 },
        reason: 'With a scout ahead, take improved aiming to place each shell more accurately.',
      },
    ],
  },
  2417: {
    name: 'TVP T 50/51', plan: 'tvp', sampleSize: 241983,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['vents', 'stabilizer', 'aiming'], sample: { rank: 1, battles: 63235, damage: 2230, assist: 529 },
        reason: 'Take improved aiming for bursts from a prepared firing position.',
      },
      {
        items: ['vents', 'stabilizer', 'turbo'], sample: { rank: 4, battles: 13824, damage: 2296, assist: 555 },
        reason: 'The turbo helps you get in and out of cover to deliver a burst.',
      },
    ],
  },
  60225: {
    name: 'Bat.-Châtillon Bourrasque', plan: 'bourrasque', sampleSize: 500000,
    crew: [['commander', 'radioman'], ['driver'], ['gunner', 'loader']],
    builds: [
      {
        items: ['vents', 'stabilizer', 'aiming'], sample: { rank: 3, battles: 55481, damage: 1817, assist: 521 },
        reason: 'Improve stabilization and accuracy to land both shots.',
      },
      {
        items: ['vision', 'optics', 'exhaust'], sample: { rank: 2, battles: 78752, damage: 1525, assist: 1150 },
        reason: 'On open maps with no scouts, trade gun handling for vision and concealment.',
      },
    ],
  },
  61505: {
    name: 'ELC EVEN 90', plan: 'elc', sampleSize: 500000,
    crew: [['commander', 'radioman'], ['driver'], ['gunner', 'loader']],
    builds: [
      {
        items: ['vision', 'optics', 'exhaust'], sample: { rank: 1, battles: 375407, damage: 632, assist: 1517 },
        reason: 'Use concealment and vision to spot through foliage.',
      },
      {
        items: ['vision', 'binoculars', 'exhaust'], sample: { rank: 2, battles: 50066, damage: 598, assist: 1561 },
        reason: 'For stationary scouting from bushes, let binoculars activate before relying on the extra view range.',
      },
    ],
  },
  19009: {
    name: 'Panhard EBR 105', plan: 'ebr', sampleSize: 500000,
    crew: [['commander', 'loader'], ['gunner'], ['driver'], ['radioman']],
    builds: [
      {
        items: ['vision', 'optics', 'exhaust'], sample: { rank: 1, battles: 385460, damage: 1350, assist: 1868 },
        reason: 'Use concealment to cross open terrain.',
      },
      {
        items: ['exhaust', 'optics', 'rammer'], sample: { rank: 4, battles: 8980, damage: 1821, assist: 1223 },
        reason: 'When hunting enemy scouts, keep optics and exhaust but take a rammer for faster follow-up shots.',
      },
    ],
  },
  19201: {
    name: 'T-100 LT', plan: 't100', sampleSize: 343806,
    crew: [['commander', 'radioman'], ['driver'], ['gunner', 'loader']],
    builds: [
      {
        items: ['vision', 'optics', 'exhaust'], sample: { rank: 1, battles: 272097, damage: 1257, assist: 2048 },
        reason: 'Spot vehicles behind foliage while staying concealed.',
      },
      {
        items: ['exhaust', 'optics', 'rammer'], sample: { rank: 9, battles: 1806, damage: 1634, assist: 1245 },
        reason: 'For close fights, trade the vision system for faster reloads. Keep exhaust for the approach.',
      },
    ],
  },
  17217: {
    name: 'AMX 13 105', plan: 'scout', sampleSize: 277900,
    crew: [['commander', 'radioman'], ['driver'], ['gunner', 'loader']],
    builds: [
      {
        items: ['vision', 'optics', 'exhaust'], sample: { rank: 1, battles: 209840, damage: 1503, assist: 1785 },
        reason: 'Stay hidden while spotting in the opening minutes.',
      },
      {
        items: ['optics', 'stabilizer', 'vents'], sample: { rank: 5, battles: 5019, damage: 1819, assist: 1063 },
        reason: 'On maps with short sight lines, improve gun handling for quick bursts.',
      },
    ],
  },
  64817: {
    name: 'Type 64', plan: 'type64', sampleSize: 123164,
    crew: [['commander'], ['gunner'], ['driver'], ['radioman'], ['loader']],
    builds: [
      {
        items: ['optics', 'exhaust', 'rammer'], sample: { rank: 1, battles: 36097, damage: 891, assist: 597 },
        reason: 'Optics and exhaust support moving scouts while the rammer shortens reloads.',
      },
      {
        items: ['optics', 'rammer', 'stabilizer'], sample: { rank: 3, battles: 12054, damage: 990, assist: 500 },
        reason: 'When duelling other light tanks, swap exhaust for a stabilizer.',
      },
    ],
  },
  8737: {
    name: 'T95', plan: 'assault', sampleSize: 121982,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 1, battles: 43551, damage: 1996, assist: 345 },
        reason: 'The turbo helps you keep up with a push.',
      },
      {
        items: ['vents', 'rammer', 'turbo'], sample: { rank: 3, battles: 10673, damage: 1833, assist: 343 },
        reason: 'When supporting a push from cover, take vents for reload speed and keep the turbo.',
      },
    ],
  },
  52561: {
    name: 'Tortoise', plan: 'tortoise', sampleSize: 66626,
    crew: [['commander'], ['gunner'], ['driver'], ['radioman'], ['loader'], ['loader']],
    builds: [
      {
        items: ['hardening', 'rammer', 'turbo'], sample: { rank: 1, battles: 31465, damage: 1935, assist: 341 },
        reason: 'Stay with the front line and get moving again after track damage.',
      },
      {
        items: ['vents', 'rammer', 'turbo'], sample: { rank: 3, battles: 6784, damage: 1862, assist: 356 },
        reason: 'When allies absorb the hits, take vents to keep firing down a lane.',
      },
    ],
  },
  4737: {
    name: 'Strv 103B', plan: 'strv', sampleSize: 500000,
    crew: [['commander'], ['driver', 'gunner'], ['radioman', 'loader']],
    builds: [
      {
        items: ['vents', 'rammer', 'turbo'], sample: { rank: 1, battles: 103832, damage: 2513, assist: 382 },
        reason: 'Use the turbo for small position changes and vents for crew efficiency.',
      },
      {
        items: ['optics', 'rammer', 'turbo'], sample: { rank: 3, battles: 33516, damage: 2488, assist: 484 },
        reason: 'Use optics to spot your own targets while moving between firing positions.',
      },
    ],
  },
  19217: {
    name: 'Grille 15', plan: 'ambush', sampleSize: 500000,
    crew: [['commander'], ['gunner'], ['driver'], ['radioman'], ['loader'], ['loader']],
    builds: [
      {
        items: ['rammer', 'aiming', 'rotation'], sample: { rank: 2, battles: 51363, damage: 2257, assist: 278 },
        reason: 'The rotation mechanism helps you switch targets despite limited gun traverse.',
      },
      {
        items: ['rammer', 'aiming', 'turbo'], sample: { rank: 4, battles: 38929, damage: 2203, assist: 281 },
        reason: 'Take the turbo if you change flanks more often than firing sectors.',
      },
    ],
  },
  45057: {
    name: 'SU-130PM', plan: 'ambush', sampleSize: 500000,
    crew: [['commander', 'radioman'], ['driver'], ['gunner'], ['loader'], ['loader']],
    builds: [
      {
        items: ['rammer', 'aiming', 'optics'], sample: { rank: 1, battles: 95482, damage: 1611, assist: 244 },
        reason: 'With few friendly scouts, use optics to find your own targets.',
      },
      {
        items: ['rammer', 'aiming', 'exhaust'], sample: { rank: 5, battles: 19682, damage: 1700, assist: 197 },
        reason: 'Exhaust helps you move into position undetected.',
      },
    ],
  },
  13905: {
    name: 'FV4005 Stage II', plan: 'fv4005', sampleSize: 500000,
    crew: [['commander', 'radioman'], ['gunner'], ['driver'], ['loader'], ['loader']],
    builds: [
      {
        items: ['rammer', 'aiming', 'vents'], sample: { rank: 4, battles: 33067, damage: 1875, assist: 208 },
        reason: 'Use vents for aiming and reloading when you can fire from cover.',
      },
      {
        items: ['rammer', 'aiming', 'drive'], sample: { rank: 10, battles: 18807, damage: 1865, assist: 187 },
        reason: 'When switching targets often, trade vents for faster aiming.',
      },
    ],
  },
  16417: {
    name: 'M44', plan: 'artillery', sampleSize: 51671,
    crew: [['commander', 'radioman'], ['driver'], ['gunner'], ['loader'], ['loader']],
    builds: [
      {
        items: ['rammer', 'drive', 'rotation'], sample: { rank: 1, battles: 29268, damage: 616, assist: 45 },
        reason: 'Reduce dispersion when turning the hull between flanks.',
      },
      {
        items: ['rammer', 'drive', 'turbo'], sample: { rank: 3, battles: 2229, damage: 591, assist: 40 },
        reason: 'Take the turbo if you move after each shot.',
      },
    ],
  },
  8481: {
    name: 'T92 HMC', plan: 't92', sampleSize: 220748,
    crew: [['commander'], ['gunner'], ['driver'], ['radioman'], ['loader'], ['loader']],
    builds: [
      {
        items: ['rammer', 'drive', 'rotation'], sample: { rank: 1, battles: 139958, damage: 1547, assist: 66 },
        reason: 'Steady the gun when you frequently adjust your firing direction.',
      },
      {
        items: ['rammer', 'drive', 'turbo'], sample: { rank: 3, battles: 17493, damage: 1466, assist: 59 },
        reason: 'Take the turbo if you need to reach new firing positions faster.',
      },
    ],
  },
};
