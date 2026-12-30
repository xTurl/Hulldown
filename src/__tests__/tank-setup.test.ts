import { describe, expect, it } from 'vitest';
import { parseVehicleEncyclopedia } from '../main/services/wg-vehicles';
import { setupIcons } from '../renderer/data/setup-icons';
import { tankGuides } from '../renderer/data/tank-setups';
import { equipmentEffects, equipmentNames, roleNames, tankSetup } from '../renderer/utils/tankSetup';
import { translator } from '../shared/i18n';
import { equipmentTypes, perkIds, type CrewRole, type Perk } from '../shared/types/tank-setup';

const pl = translator('pl');
const vehicle = { tank_id: 42, tag: 'G42', name: 'Example' };
const one = (data: object) => parseVehicleEncyclopedia({ 42: { ...vehicle, ...data } })!.vehicles[42];

describe('vehicle setup metadata', () => {
  it('keeps main roles first and repeated seats separate, and selects only standard devices', () => {
    const row = one({
      crew: [
        { member_id: 'loader', roles: { radioman: 'Radio Operator', loader: 'Loader' } },
        { member_id: 'loader', roles: { loader: 'Loader' } },
      ],
      // The consumable named Turbocharger, a bounty rammer and an unknown ID do not qualify.
      provisions: [3835, 13561, 999999, 20985, 21241, 22265, 22521, 17401],
    });
    expect(row.setup).toEqual({ crew: [['loader', 'radioman'], ['loader']], equipment: ['rammer', 'stabilizer', 'binoculars'] });
    expect(parseVehicleEncyclopedia({ 42: row }, 'cache')!.vehicles[42]).toEqual(row);
    expect(one({ provisions: [3835, 13561] }).setup?.equipment).toEqual([]);
  });

  it('isolates malformed optional fields, cached junk and legacy entries from vehicle statistics', () => {
    expect(one({}).setup).toBeUndefined();
    expect(one({ crew: [{ member_id: 'driver', roles: { loader: 'Loader' } }], provisions: [25593] }).setup)
      .toEqual({ equipment: ['turbo'] });
    expect(one({ crew: [{ member_id: 'driver', roles: { driver: 'D', future: 'New' } }] }).setup).toBeUndefined();
    expect(one({ crew: [{ member_id: 'driver', roles: { driver: 'D' } }], provisions: [null] }).setup)
      .toEqual({ crew: [['driver']] });
    const cached = { ...vehicle, setup: { crew: [['driver', 'driver']], equipment: ['unknown'] } };
    expect(parseVehicleEncyclopedia({ 42: cached }, 'cache')!.vehicles[42]).toMatchObject({ name: 'Example',
      setup: { crew: undefined, equipment: undefined } });
  });
});

describe('equipment and crew guides', () => {
  it('keeps observations with their equipment when switching order or filtering an unsupported option', () => {
    const [turbo, stabilizer] = tankSetup(7169).builds;
    expect(turbo).toMatchObject({ items: ['hardening', 'rammer', 'turbo'], sample: { rank: 1, battles: 122334 } });
    expect(stabilizer).toMatchObject({ items: ['hardening', 'rammer', 'stabilizer'], sample: { rank: 2, battles: 64417 } });
    const filtered = tankSetup(7169, 'heavyTank', 10, { equipment: ['hardening', 'rammer', 'stabilizer'] });
    expect(filtered.builds).toEqual([stabilizer]);
    expect(filtered.sampleSize).toBe(500000);
    const generic = tankSetup(7169, 'heavyTank', 10, { equipment: ['turbo', 'vents', 'aiming'] });
    expect(generic.byClass).toBe(true);
    expect(generic.sampleSize).toBeUndefined();
    expect(generic.builds).toHaveLength(1);
    expect(generic.builds[0].sample).toBeUndefined();
  });

  it('can show both reviewed samples offline for every curated tank and keeps class suggestions separate', () => {
    for (const id of Object.keys(tankGuides).map(Number)) {
      const { builds, sampleSize } = tankSetup(id);
      expect(builds.reduce((sum, b) => sum + b.sample!.battles, 0)).toBeLessThanOrEqual(sampleSize!);
      expect(new Set(builds.map(b => b.sample?.rank)).size).toBe(2);
      for (const { sample } of builds) {
        expect(sample).toBeDefined();
        for (const value of Object.values(sample!)) {
          expect(Number.isInteger(value)).toBe(true);
          expect(value).toBeGreaterThan(0);
        }
        expect(sample!.rank).toBeLessThanOrEqual(10);
      }
    }
    const other = tankSetup(42, 'lightTank', 8, { equipment: [...equipmentTypes] });
    expect(other.builds.map(b => b.sample)).toEqual([undefined, undefined]);
  });

  it('prioritizes repairs earlier on Bourrasque and assigns bonus training to the right seat', () => {
    const burst = tankSetup(60225);
    for (const seat of burst.crew) expect(seat.order.slice(0, 3)).toEqual(['Concealment', 'Brothers in Arms', 'Repairs']);
    expect(burst.crew[2].bonus[0].order).toEqual(['Intuition', 'Ammo Tuning', 'Perfect Charge']);
    expect(burst.builds[0].sample!.damage).toBeGreaterThan(burst.builds[1].sample!.damage);
    expect(burst.builds[0].sample!.assist).toBeLessThan(burst.builds[1].sample!.assist);
    expect(tankSetup(4737).crew[1].bonus[0].order).toEqual(['Deadeye', 'Concentration', 'Armorer']);
    expect(tankSetup(19201).crew[0].bonus[0].order).toEqual(['Situational Awareness', 'Communications Expert', 'Jamming']);
  });

  it('matches each individual skill to its qualification and keeps duplicate crew in sync', () => {
    for (const id of Object.keys(tankGuides).map(Number)) {
      const trained = new Map<CrewRole, Perk[]>();
      for (const seat of tankSetup(id).crew) {
        if (trained.has(seat.role)) expect(seat.order).toEqual(trained.get(seat.role));
        trained.set(seat.role, seat.order);
        for (const { role, order } of [seat, ...seat.bonus]) {
          for (const name of order) {
            const skill = perkIds[name];
            // WG gives Firefighting a legacy ID without the radio operator prefix.
            if (skill.includes('_')) expect(skill.split('_')[0]).toBe(role);
            if (skill === 'fireFighting') expect(role).toBe('radioman');
          }
        }
      }
    }
  });

  it('gives each suggested perk, qualification and device its own local icon', () => {
    const names = new Set<keyof typeof setupIcons>(equipmentTypes);
    for (const id of Object.keys(tankGuides).map(Number)) {
      for (const seat of tankSetup(id).crew) {
        for (const row of [seat, ...seat.bonus]) {
          names.add(row.role);
          row.order.forEach(perk => names.add(perk));
        }
      }
    }
    const paths = [...names].map(name => setupIcons[name]);
    expect(paths.every(path => path.startsWith('M'))).toBe(true);
    expect(new Set(paths).size).toBe(names.size);
  });

  it('provides two distinct standard configurations and six translated perks per seat entirely offline', () => {
    const messages = new Set([...Object.values(roleNames), ...Object.values(equipmentNames), ...Object.values(equipmentEffects)]);
    expect(Object.keys(tankGuides)).toHaveLength(30);
    let seats = 0, bonus = 0;
    for (const id of Object.keys(tankGuides).map(Number)) {
      const guide = tankSetup(id);
      expect(guide.byClass).toBe(false);
      expect(guide.builds).toHaveLength(2);
      expect(new Set(guide.builds.flatMap(b => b.items)).size).toBeGreaterThan(3);
      for (const { items, reason } of guide.builds) {
        expect(items).toHaveLength(3);
        expect(new Set(items).size).toBe(3);
        messages.add(reason);
      }
      messages.add(guide.priority!);
      for (const seat of guide.crew) {
        seats++;
        expect(seat.order).toHaveLength(6);
        expect(new Set(seat.order).size).toBe(6);
        seat.order.forEach(name => messages.add(name));
        for (const extra of seat.bonus) {
          bonus++;
          expect(extra.order).toHaveLength(3);
          expect(new Set(extra.order).size).toBe(3);
          for (const name of extra.order) {
            expect(['Repairs', 'Concealment', 'Brothers in Arms']).not.toContain(name);
            messages.add(name);
          }
        }
      }
    }
    expect({ seats, bonus }).toEqual({ seats: 131, bonus: 28 });
    for (const label of messages) expect(pl(label), label).not.toBe(label);
  });

  it('keeps bonus qualifications with their owner, even with multiple loaders or combined roles', () => {
    const is7 = tankSetup(7169);
    expect(is7.crew.slice(3)).toMatchObject([
      { role: 'loader', number: 1, bonus: [{ role: 'radioman' }] },
      { role: 'loader', number: 2, bonus: [] },
    ]);
    expect(is7.crew[3].order).toEqual(is7.crew[4].order);
    expect(tankSetup(4737).crew.map(s => s.bonus.map(b => b.role))).toEqual([[], ['gunner'], ['loader']]);
    expect(tankSetup(6209).crew[1].bonus[0].order[0]).toBe('Mag Mastery');
    expect(tankSetup(6209).builds.flatMap(b => b.items)).not.toContain('rammer');
    expect(tankSetup(64817).builds.flatMap(b => b.items)).not.toContain('vents');
  });

  it('uses newer compatibility and seat data without changing built-in guides', () => {
    const guide = tankSetup(7169, 'heavyTank', 10, { equipment: ['hardening', 'rammer', 'turbo'], crew: [['commander']] });
    expect(guide.builds.map(b => b.items)).toEqual([['hardening', 'rammer', 'turbo']]);
    expect(guide.crew).toHaveLength(1);
    expect(tankSetup(7169, 'heavyTank', 10, { equipment: [] }).builds).toEqual([]);
    expect(tankSetup(7169).builds).toHaveLength(2);
  });

  it('finds substitutes on lower tiers without recommending unsupported gun equipment', () => {
    const equipment = ['hardening', 'turbo', 'vents', 'optics', 'exhaust', 'binoculars', 'drive'] as const;
    const result = tankSetup(849, 'mediumTank', 4, { equipment: [...equipment] });
    expect(result.builds.map(b => b.items)).toEqual([['vents', 'drive', 'turbo'], ['optics', 'vents', 'turbo']]);
  });

  it('only offers complete, distinct, compatible class setups and handles tiers I–III', () => {
    const setup = { equipment: ['optics', 'stabilizer', 'vents'] as const };
    for (const tier of [1, 2, 3, 4, 11]) {
      const result = tankSetup(42, 'mediumTank', tier, { equipment: [...setup.equipment] });
      expect(result.byClass).toBe(true);
      expect(result.noSlots).toBe(tier === 1);
      expect(result.builds).toHaveLength(tier === 1 ? 0 : tier < 4 ? 2 : 1);
      for (const build of result.builds) {
        expect(build.items).toHaveLength(Math.min(3, tier - 1));
        expect(build.items.every(item => setup.equipment.some(k => k === item))).toBe(true);
      }
    }
    expect(tankSetup(42, 'SPG', 9, { equipment: ['drive'] }).builds).toEqual([]);
    expect(tankSetup(42, 'unknown', 9, { equipment: [...equipmentTypes] }).builds).toEqual([]);
    expect(tankSetup(42).crew).toEqual([]);
    for (const type of ['heavyTank', 'lightTank', 'mediumTank', 'AT-SPG', 'SPG']) {
      const result = tankSetup(42, type, 8, { crew: [['commander', 'gunner', 'radioman']], equipment: [...equipmentTypes] });
      expect(result.builds).toHaveLength(2);
      expect(result.crew[0].bonus).toHaveLength(2);
      for (const { reason } of result.builds) expect(pl(reason)).not.toBe(reason);
    }
  });
});
