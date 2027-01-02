import { lstatSync } from 'node:fs';
import path from 'node:path';
import {
  crewRoles, deviceIds, fieldIconFallbacks, perkIds, type FieldIcons, type SetupIcons,
} from '../../shared/types/tank-setup';
import type { BattleIcons } from '../../shared/types/battle-map';
import { vehicleImageKey } from '../../shared/utils/vehicles';
import { withPackage } from './wot-package';

// Full icon inventory in WoT PC 2.4.2. The remaining standard and experimental
// devices have their own artwork. Bond and bounty devices reuse base images.
const equipment = [
  ...Object.values(deviceIds), 'improvedConfiguration', 'antifragmentationLining',
  'camouflageNet', 'grousers', 'improvedRadioCommunication',
  'modernizedAimDrivesAimingStabilizer', 'modernizedTurbochargerRotationMechanism',
  'modernizedExtraHealthReserveAntifragmentationLining', 'modernizedImprovedSightsEnhancedAimDrives',
];
const skills = [
  ...Object.values(perkIds), 'armorPatching', 'commander_holdLine', 'commander_staySharp', 'commander_tutor',
  'driver_bulletproof', 'driver_reliablePlacement', 'driver_suspensionRepair', 'gunner_loneWolf',
  'gunner_pointBlast', 'radioman_battleTempered', 'radioman_threatSearch', 'offspring_brotherhood',
  'sabaton_brotherhood', 'witches_brotherhood', 'yha_brotherhood',
];
const variants = (id: string) => [id, id + '_disabled'];
const modifications = Object.keys(fieldIconFallbacks).flatMap(variants);
// The client also contains a separate wheeled tree, currently unused by the EU roster.
const wheeled = ['reinforcedStructure', 'improvedSelfRepairingWheels'].flatMap(variants);

const prefix = 'gui/maps/icons/';
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const sources = [
  ['library/critical_damage', 36, ['hit_ricochet', 'hit_blocked', 'hit_critical_track', 'hit_critical']],
  ['achievement/32x32', 32, ['markOfMastery1', 'markOfMastery2', 'markOfMastery3', 'markOfMastery4']],
  ['vehParams/mechanics/shells', 24, ['ARMOR_PIERCING', 'ARMOR_PIERCING_CR', 'HOLLOW_CHARGE', 'HIGH_EXPLOSIVE']],
  ['vehPostProgression/actionItems/pairModifications/120x120', 120, [...modifications, ...wheeled]],
  ['quests/bonuses/big', 80, equipment],
  ['artefact', 48, equipment],
  ['tankmen/skills/80x80', 80, skills],
  ['tankmen/skills/big', 52, skills],
  ['library/qualifiers/42x42', 42, crewRoles],
  ['tankmen/roles/24x24_new', 24, crewRoles],
] as const;
// Client nation IDs in compact vehicle descriptors. Keep this order.
export const vehicleNations = ['ussr', 'germany', 'usa', 'china', 'france', 'uk', 'japan', 'czech', 'sweden', 'poland', 'italy'];
const paths = new Map<string, { id: string; width: number; height: number }>(sources.flatMap(([directory, size, ids]) =>
  ids.map(id => [prefix + directory + '/' + id + '.png', { id, width: size, height: size }] as const)));
for (const nation of vehicleNations)
  paths.set(prefix + 'flags/60x40/' + nation + '.png', { id: 'flag-' + nation, width: 60, height: 40 });
const parts = ['gui-part1', 'gui-part2', 'gui-part3', 'gui-part4'];

type Images = ReadonlyMap<string, string>;
let cached: {
  folder: string; version: string; images: Images;
  contours: Map<string, string | undefined>;
  thumbnails: Map<string, string | undefined>;
} | undefined;

// Only allowlisted package members reach the renderer. Refresh the in-memory
// cache when the configured installation or any of its packages changes.
export function readGameIcons(replaysDir: string): Images {
  if (!replaysDir || !path.isAbsolute(replaysDir)) return new Map();
  const folder = path.resolve(replaysDir, '..', 'res', 'packages');
  const stamps = parts.map(part => {
    try {
      const file = lstatSync(path.join(folder, part + '.pkg'));
      return file.isFile() ? file.size + ':' + file.mtimeMs : '';
    } catch { return ''; }
  });
  const version = stamps.join('|');
  if (cached?.folder === folder && cached.version === version) return cached.images;
  const images = new Map<string, string>();
  const sizes = new Map<string, number>();
  for (const [i, part] of parts.entries()) {
    if (!stamps[i]) continue;
    try {
      withPackage(folder, part, load => {
        for (const [key, { id, width, height }] of paths) {
          if ((sizes.get(id) ?? 0) >= width) continue;
          try {
            const data = load(key, 32 * 1024);
            if (data.length < 45 || !data.subarray(0, png.length).equals(png) ||
                data.readUInt32BE(16) !== width || data.readUInt32BE(20) !== height) continue;
            images.set(id, 'data:image/png;base64,' + data.toString('base64'));
            sizes.set(id, width);
          } catch { /* Missing from this part or damaged. */ }
        }
      }, paths);
    } catch { /* A missing package should not hide icons from other parts. */ }
  }
  cached = { folder, version, images, contours: new Map(), thumbnails: new Map() };
  return images;
}

// Read the directory of each package once per batch, even for a full garage page.
export function readTankThumbnails(replaysDir: string, keys: string[]): Record<string, string> {
  const images = readGameIcons(replaysDir);
  if (!cached || cached.images !== images) return {};
  const { folder, thumbnails } = cached;
  const wanted = new Map<string, string>();
  const valid = keys.filter(key => key.length <= 120 && vehicleImageKey.test(key));
  for (const key of valid) {
    for (const variant of [key, key.replace(/_v\d+$/, '')]) {
      if (!thumbnails.has(variant)) wanted.set(prefix + 'vehicle/' + variant + '.png', variant);
    }
  }
  for (const part of parts) {
    if (!wanted.size) break;
    try {
      withPackage(folder, part, load => {
        for (const [member, key] of wanted) {
          try {
            const data = load(member, 48 * 1024);
            if (data.length < 45 || !data.subarray(0, png.length).equals(png) ||
                data.readUInt32BE(16) !== 160 || data.readUInt32BE(20) !== 100) continue;
            thumbnails.set(key, 'data:image/png;base64,' + data.toString('base64'));
            wanted.delete(member);
          } catch { /* Missing from this part or damaged. */ }
        }
      }, wanted);
    } catch { /* Optional GUI package. */ }
  }
  for (const key of wanted.values()) thumbnails.set(key, undefined);
  const result: Record<string, string> = {};
  for (const key of valid) {
    const image = thumbnails.get(key) ?? thumbnails.get(key.replace(/_v\d+$/, ''));
    if (image) result[key] = image;
  }
  while (thumbnails.size > 256) thumbnails.delete(thumbnails.keys().next().value!);
  return result;
}

export function readFieldIcons(replaysDir: string): FieldIcons {
  const images = readGameIcons(replaysDir);
  return Object.fromEntries(modifications.filter(id => images.has(id)).map(id => [id, images.get(id)]));
}

export function localSetupIcons(replaysDir: string): SetupIcons {
  const images = readGameIcons(replaysDir);
  const names = { ...deviceIds, ...perkIds, ...Object.fromEntries(crewRoles.map(role => [role, role])) };
  return Object.fromEntries(Object.entries(names).filter(([, id]) => images.has(id)).map(([key, id]) => [key, images.get(id)]));
}

const battleImages = {
  ricochet: 'hit_ricochet', blocked: 'hit_blocked', critical: 'hit_critical', trackDamaged: 'hit_critical_track',
  AP: 'ARMOR_PIERCING', APCR: 'ARMOR_PIERCING_CR', HEAT: 'HOLLOW_CHARGE', HE: 'HIGH_EXPLOSIVE',
  markOfMastery1: 'markOfMastery1', markOfMastery2: 'markOfMastery2',
  markOfMastery3: 'markOfMastery3', markOfMastery4: 'markOfMastery4',
} satisfies Partial<Record<keyof BattleIcons, string>>;

export function readBattleIcons(replaysDir: string, key: string): BattleIcons {
  const images = readGameIcons(replaysDir);
  const icons: BattleIcons = Object.fromEntries(Object.entries(battleImages)
    .filter(([, id]) => images.has(id)).map(([id, name]) => [id, images.get(name)]));
  if (!cached || cached.images !== images || key.length > 120 || !vehicleImageKey.test(key)) return icons;
  const { folder, contours } = cached;
  if (!contours.has(key)) {
    const member = prefix + 'vehicle/contour/' + key + '.png';
    const wanted = new Map([[member, true]]);
    let image: string | undefined;
    for (const part of parts) {
      try {
        const data = withPackage(folder, part, load => load(member, 8192), wanted);
        if (data.length < 45 || !data.subarray(0, png.length).equals(png) ||
            data.readUInt32BE(16) < 1 || data.readUInt32BE(16) > 128 || data.readUInt32BE(20) !== 24) continue;
        image = 'data:image/png;base64,' + data.toString('base64');
        break;
      } catch { /* Optional, split across the GUI packages. */ }
    }
    if (contours.size >= 128) contours.clear();
    contours.set(key, image);
  }
  const contour = contours.get(key);
  if (contour) icons.contour = contour;
  return icons;
}
