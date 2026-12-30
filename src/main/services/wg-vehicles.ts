import { z } from 'zod';
import { crewRoles, equipmentTypes, type CrewSeat, type Equipment, type TankSetup } from '../../shared/types/tank-setup';

// Standard optionalDevice IDs from WG encyclopedia/provisions (PC 2.4.2).
// Different classes have different IDs. Never match consumables by display name.
const equipmentIds: Record<Equipment, number[]> = {
  hardening: [23545, 23801, 24057], rammer: [20985, 21241], stabilizer: [22265, 22521],
  turbo: [25081, 25337, 25593], vents: [19449, 19705, 19961], aiming: [26105, 26361],
  optics: [18169, 18425, 18681], vision: [25849], exhaust: [22777, 23033, 23289],
  binoculars: [17401, 17657, 17913], rotation: [24569, 24825], drive: [21497, 21753, 22009],
};

const role = z.enum(crewRoles);
const wgCrew = z.array(z.object({
  member_id: role, roles: z.partialRecord(role, z.string()),
}).refine(row => Object.hasOwn(row.roles, row.member_id))
  .transform(({ member_id, roles }): CrewSeat => [member_id, ...crewRoles.filter(r => r !== member_id && Object.hasOwn(roles, r))])
).min(1).max(12);
const provisions = z.array(z.int().positive()).max(512);

function vehicleSetup(crew: unknown, ids: unknown): TankSetup | undefined {
  const seats = wgCrew.safeParse(crew);
  const items = provisions.safeParse(ids);
  if (!seats.success && !items.success) return;
  const allowed = items.success ? new Set(items.data) : null;
  return {
    crew: seats.data,
    equipment: allowed ? equipmentTypes.filter(key => equipmentIds[key].some(id => allowed.has(id))) : undefined,
  };
}

// Revalidate the compact representation on both cache paths, including stale details.
export const cachedSetup = z.object({
  crew: z.array(z.tuple([role], role).refine(row => new Set(row).size === row.length)).min(1).max(12).optional().catch(undefined),
  equipment: z.array(z.enum(equipmentTypes)).max(equipmentTypes.length).optional().catch(undefined),
}).optional().catch(undefined);

export interface WgVehicle {
  tank_id: number;
  name: string;
  tag: string;
  tier?: number;
  type?: string;
  nation?: string;
  is_premium?: boolean;
  setup?: TankSetup;
}

// A successful response can contain null for an individual tank. The player's
// counters are independent of these labels and must still be kept for that ID.
export function parseVehicleEncyclopedia(data: unknown, source: 'wg' | 'cache' = 'wg') {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const entries = Object.entries(data);
  const vehicles: Record<number, WgVehicle> = {};
  let missing = 0, invalid = 0;
  for (const [id, vehicle] of entries) {
    if (vehicle == null) { missing++; continue; }
    const { tank_id, name, tag, tier, type, nation, is_premium } = vehicle;
    if (!Number.isSafeInteger(tank_id) || tank_id <= 0 || String(tank_id) !== id ||
        typeof name !== 'string' || !name.trim() || typeof tag !== 'string' || !tag.trim()) {
      invalid++;
      continue;
    }
    vehicles[tank_id] = {
      tank_id, name, tag,
      tier: Number.isSafeInteger(tier) ? tier : undefined,
      type: typeof type === 'string' ? type : undefined,
      nation: typeof nation === 'string' ? nation : undefined,
      is_premium: typeof is_premium === 'boolean' ? is_premium : undefined,
      setup: source === 'cache' ? cachedSetup.parse(vehicle.setup) : vehicleSetup(vehicle.crew, vehicle.provisions),
    };
  }
  return { vehicles, missing, invalid, total: entries.length };
}
