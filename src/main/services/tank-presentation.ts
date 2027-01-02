import path from 'node:path';
import type { TankPresentation, VehicleModel } from '../../shared/types/tank-presentation';
import { readGameIcons, vehicleNations } from './game-icons';
import { packedFields, packedRoot } from './packed-xml';
import { withPackage } from './wot-package';

function integer(kind: number, data: Buffer) {
  if (kind === 1 && data.length <= 4 && /^\d+$/.test(data.toString())) return Number(data.toString());
  if (kind === 2 && data.length <= 2) return data.length ? data.readUIntLE(0, data.length) : 0;
}

// Read only presentation fields. Never use client metadata for rating calculations.
function vehicleModels(xml: Buffer, nation: string, nationId: number) {
  const { names, section } = packedRoot(xml);
  const vehicles: VehicleModel[] = [];
  for (const item of packedFields(names, section)) {
    if (item.kind || !item.name || !/^[a-zA-Z0-9_-]{1,96}$/.test(item.name)) continue;
    let id: number | undefined, tier: number | undefined, type: string | undefined;
    for (const field of packedFields(names, item.section)) {
      if (field.name === 'id') id = integer(field.kind, field.section);
      if (field.name === 'level') tier = integer(field.kind, field.section);
      if (field.name === 'tags' && field.kind === 1 && field.section.length <= 4096)
        type = field.section.toString().split(/\s+/).find(t => /^(lightTank|mediumTank|heavyTank|AT-SPG|SPG)$/.test(t));
    }
    if (id == null || id > 4095 || !tier || tier > 11) continue;
    // The compact vehicle descriptor stores the nation in bits 4–7.
    vehicles.push({ tankId: id * 256 + nationId * 16 + 1, key: nation + '-' + item.name, tier, type });
  }
  return vehicles;
}

export function readTankPresentation(replaysDir: string): TankPresentation {
  const result: TankPresentation = { vehicles: [], flags: {}, mastery: {} };
  if (!replaysDir || !path.isAbsolute(replaysDir)) return result;
  const images = readGameIcons(replaysDir);
  for (const nation of vehicleNations) {
    const flag = images.get('flag-' + nation);
    if (flag) result.flags[nation] = flag;
  }
  for (const rank of [1, 2, 3, 4]) {
    const badge = images.get('markOfMastery' + rank);
    if (badge) result.mastery[rank] = badge;
  }
  const folder = path.resolve(replaysDir, '..', 'res', 'packages');
  try {
    withPackage(folder, 'scripts', load => {
      for (const [index, nation] of vehicleNations.entries()) {
        try {
          const xml = load('scripts/item_defs/vehicles/' + nation + '/list.xml', 256 * 1024);
          result.vehicles.push(...vehicleModels(xml, nation, index));
        } catch { /* Missing or incompatible nation list. */ }
      }
    });
  } catch { /* Replay archives may have no client files. */ }
  return result;
}
