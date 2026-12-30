import type { ShellType, ShotEffect } from '../../../shared/types/battle-map';

export type ImpactDetails = [points: [effect: number, component: number | null][], flags: number | null];

export function recordedAmmo(ammo: unknown): { ammo?: ShellType } {
  return ammo === 'AP' || ammo === 'APCR' || ammo === 'HEAT' || ammo === 'HE' ? { ammo } : {};
}

// PC 2.3/2.4 VEHICLE_HIT_EFFECT, TankPartIndexes and VEHICLE_HIT_FLAGS.
// The impact supplies the outcome and location. Only the matching feedback
// can confirm that a particular module was damaged.
const ricochet = 1 << 3, armorResisted = 1 << 5, deviceContact = (1 << 8) | (1 << 9);
const deviceDamaged = 1 << 10, chassisDamaged = 1 << 11, gunDamaged = 1 << 12;

export function validPoints(points: unknown): points is ImpactDetails[0] {
  return Array.isArray(points) && points.length >= 1 && points.length <= 2 && points.every(p =>
    Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && p[0] >= 0 && p[0] <= 6 &&
    (p[1] === null || (Number.isInteger(p[1]) && p[1] >= 0 && p[1] <= 255)));
}

export function shotEffects(details?: ImpactDetails | null, wheeled?: boolean, duelPenetrations?: number): ShotEffect[] | undefined {
  if (!Array.isArray(details) || details.length !== 2 || !validPoints(details[0])) return;
  const [points, feedback] = details;
  const flags = feedback != null && Number.isInteger(feedback) && feedback >= 0 && feedback <= 0xffffffff ? feedback : 0;
  const effects: ShotEffect[] = [];
  // Only a lone type 1 contact or explicit projectile feedback supports a
  // ricochet. A type 2 or multi-contact deflection need not count in WoT.
  const [first, second] = points;
  if ((first[0] === 1 || first[0] === 2) && second?.[0] === 3) effects.push('deflectedBlocked');
  else if ((!second && first[0] === 1) || flags & ricochet) effects.push('ricochet');
  else if (points.some(([code]) => code === 1 || code === 2)) effects.push('deflected');
  else if (points.some(([code]) => code === 3) || flags & armorResisted) effects.push('blocked');

  if (flags & chassisDamaged) effects.push(wheeled == null ? 'chassisDamaged' : wheeled ? 'wheelDamaged' : 'trackDamaged');
  else if (points.some(([, part]) => part === 0)) effects.push(wheeled == null ? 'chassisHit' : wheeled ? 'wheelHit' : 'trackHit');
  if (flags & gunDamaged) effects.push('gunDamaged');
  else if (points.some(([, part]) => part === 3)) effects.push('gunHit');
  if (flags & deviceDamaged && !(flags & (chassisDamaged | gunDamaged))) effects.push('moduleDamaged');
  if (!effects.length) {
    if (points.some(([code]) => code === 5 || code === 6)) effects.push('critical');
    else if (flags & deviceContact) effects.push('moduleHit');
    // Code 0 can occur even for the only hit on a tank with zero penetrations.
    // A verified zero rules out penetration. A positive total cannot identify it.
    else if (points.every(([code]) => code === 0)) effects.push(duelPenetrations === 0 ? 'blocked' : 'unconfirmed');
  }
  return effects.length ? effects : undefined;
}
