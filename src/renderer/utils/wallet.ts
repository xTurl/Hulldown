import type { WgSnapshot } from '../../shared/types/wg-account';
import type { CreditVehicle } from '../../shared/types/economy';
import { fieldVehicleById } from '../data/field-vehicles';
import { DAY } from '../../shared/utils/time';
import { tr, noun } from '../i18n';
import { clock, date, number } from './format';

export function premiumStatus({ isPremium, premiumUntil, syncedAt }: WgSnapshot, premiumBattleAt?: number | null) {
  // A missing or elapsed WG expiry cannot rule out WoT Premium.
  if (premiumUntil && premiumUntil > syncedAt && isPremium !== false) {
    const days = Math.floor((premiumUntil - syncedAt) / DAY);
    const until = tr('Premium until {0}', date.format(premiumUntil) + ' · ' + clock.format(premiumUntil));
    return days ? until + ' · ' + number(days) + ' ' + noun(days, 'day') : until;
  }
  if (isPremium) return tr('Premium active · WG did not confirm the end date');
  if (premiumBattleAt) return tr('Premium applied in the replay on {0} (+50% credits). Check the expiry in WoT.', date.format(premiumBattleAt));
  return tr('Check WoT Premium in the game. WG did not confirm its status.');
}

function label(value: string | null | undefined, id: number) {
  const name = value?.trim();
  return name && name !== String(id) && !/^#\s*\d+$/.test(name) ? name : undefined;
}

export function creditVehicles(vehicles: CreditVehicle[]) {
  // The same WG vehicle may have different replay keys across game versions.
  const history = new Map<number | string, CreditVehicle>();
  for (const t of vehicles) {
    const identity = t.tankId ?? t.key;
    const previous = history.get(identity);
    if (!previous) history.set(identity, { ...t });
    else {
      previous.battles += t.battles;
      previous.net += t.net;
      previous.timed += t.timed;
      previous.timedNet += t.timedNet;
      previous.seconds += t.seconds;
    }
  }
  return history;
}

export function garageRows(garage: WgSnapshot['garage'], vehicles: CreditVehicle[]) {
  if (!garage) return;
  const history = creditVehicles(vehicles);
  return garage.flatMap(({ id, name }) => {
    const result = history.get(id);
    const title = label(name, id) ?? fieldVehicleById.get(id)?.name ?? label(result?.name, id);
    return title ? [{ id, name: title, result }] : [];
  }).sort((a, b) => {
    const x = a.result, y = b.result;
    if (x && y) return y.net - x.net || y.battles - x.battles;
    return Number(!!y) - Number(!!x) || a.name.localeCompare(b.name);
  });
}

export function personalReserves(snapshot: WgSnapshot, now = snapshot.syncedAt) {
  if (!snapshot.reserves) return;
  const groups = new Map<string, typeof snapshot.reserves[number]>();
  for (const r of snapshot.reserves) {
    const name = label(r.label, r.id)?.replace(/\s+/g, ' ');
    if (!name || r.state === 'USED' || (r.state !== 'ACTIVE' && !r.count) ||
        (r.expires != null && r.expires <= Math.max(now, snapshot.syncedAt))) continue;
    // WG can assign several IDs to the same visible bonus. Keep distinct timers and states.
    const key = JSON.stringify([name.toLowerCase(), r.state, r.expires]);
    const group = groups.get(key);
    if (group) {
      group.count += r.count;
      group.credits ||= r.credits;
    } else groups.set(key, { ...r, label: name });
  }
  return [...groups.values()].sort((a, b) => Number(b.state === 'ACTIVE') - Number(a.state === 'ACTIVE') ||
    Number(b.credits) - Number(a.credits) || (a.expires ?? Infinity) - (b.expires ?? Infinity) || b.count - a.count);
}

export function hourlyEarners(vehicles: CreditVehicle[]) {
  return vehicles.filter(t => t.timed >= 5 && t.seconds > 0 && t.timedNet > 0)
    .map(t => ({ ...t, hourly: Math.round(t.timedNet * 3600 / t.seconds) }))
    .sort((a, b) => b.hourly - a.hourly || b.timed - a.timed).slice(0, 3);
}

export function estimatePurchase(remaining: number, tank: CreditVehicle) {
  const count = Math.ceil(remaining * tank.battles / tank.net);
  const minutes = tank.timed >= 5 && tank.seconds > 0 ? Math.ceil(count * tank.seconds / tank.timed / 60) : null;
  return { count, minutes };
}
