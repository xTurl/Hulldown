export interface WgVehicle {
  tank_id: number;
  name: string;
  tag: string;
  tier?: number;
  type?: string;
  nation?: string;
  is_premium?: boolean;
}

// A successful response can contain null for an individual tank. The player's
// counters are independent of these labels and must still be kept for that ID.
export function parseVehicleEncyclopedia(data: unknown) {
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
    };
  }
  return { vehicles, missing, invalid, total: entries.length };
}
