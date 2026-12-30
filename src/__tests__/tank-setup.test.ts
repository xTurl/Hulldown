import { describe, expect, it } from 'vitest';
import { parseVehicleEncyclopedia } from '../main/services/wg-vehicles';
import { fieldTrees } from '../renderer/data/field-modifications';
import { fieldVehicles } from '../renderer/data/field-vehicles';
import { loadoutReviewDate, loadoutStats, type EquipmentTable } from '../renderer/data/loadout-stats';
import { setupIcons } from '../renderer/data/setup-icons';
import { tankGuides, type Build } from '../renderer/data/tank-setups';
import { magazineOnly, vehicleCrews, vehicleEquipment } from '../renderer/data/vehicle-setups';
import { equipmentEffects, equipmentNames, roleNames, tankSetup, withLoadoutStats } from '../renderer/utils/tankSetup';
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
    for (const { tankId: id } of fieldVehicles) {
      const trained = new Map<CrewRole, Perk[]>();
      for (const seat of tankSetup(id).crew) {
        if (trained.has(seat.role)) expect(seat.order).toEqual(trained.get(seat.role));
        trained.set(seat.role, seat.order);
        for (const { role, order } of [seat, ...seat.bonus]) {
          for (const name of order) {
            const skill = perkIds[name];
            if (name === 'Mag Mastery') expect(magazineOnly.has(id)).toBe(true);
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
    for (const { tankId: id } of fieldVehicles) {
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

  it('provides two compatible configurations and translated perks for the entire offline catalogue', () => {
    const messages = new Set([...Object.values(roleNames), ...Object.values(equipmentNames), ...Object.values(equipmentEffects)]);
    expect(Object.keys(tankGuides)).toHaveLength(30);
    expect(fieldVehicles).toHaveLength(702);
    const ids = new Set(fieldVehicles.map(tank => tank.tankId));
    expect(new Set(vehicleCrews.keys())).toEqual(ids);
    expect(new Set(vehicleEquipment.keys())).toEqual(ids);
    expect(new Set(Object.keys(loadoutStats).map(Number))).toEqual(new Set([...ids].filter(id => !tankGuides[id])));
    let seats = 0, bonus = 0;
    for (const { tankId: id, role } of fieldVehicles) {
      const guide = tankSetup(id);
      expect(guide.byClass).toBe(false);
      if (!tankGuides[id]) {
        expect(guide.role).toBe(fieldTrees[role].role);
        const table = loadoutStats[id];
        expect(guide.sampleSize).toBe(table?.[0]);
        expect(guide.builds.filter(b => b.sample)).toHaveLength(table ? Math.min(table.length - 1, 2) : 0);
        expect(guide.crew.map(s => [s.role, ...s.bonus.map(b => b.role)])).toEqual(vehicleCrews.get(id));
      }
      expect(guide.builds).toHaveLength(2);
      expect(new Set(guide.builds.flatMap(b => b.items)).size).toBeGreaterThan(3);
      for (const { items, reason } of guide.builds) {
        expect(items).toHaveLength(3);
        expect(new Set(items).size).toBe(3);
        expect(items.every(item => vehicleEquipment.get(id)!.includes(item))).toBe(true);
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
    expect({ seats, bonus }).toEqual({ seats: 3026, bonus: 620 });
    for (const label of messages) expect(pl(label), label).not.toBe(label);
  });

  it('keeps every observed rank, count and average with its original three devices and denominator', () => {
    expect(Date.parse(loadoutReviewDate)).toBeGreaterThan(0);
    for (const [key, table] of Object.entries(loadoutStats)) {
      const id = Number(key);
      expect(tankGuides[id]).toBeUndefined();
      if (table === null) {
        expect(tankSetup(id).builds.every(build => !build.sample)).toBe(true);
        expect(tankSetup(id).sampleDate).toBeUndefined();
        continue;
      }
      const allowed = vehicleEquipment.get(id)!;
      const [total, ...rows] = table!;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.reduce((sum, [, count]) => sum + count, 0)).toBeLessThanOrEqual(total);
      const seen = new Set<string>();
      let previousRank = 0;
      for (const [rank, battles, damage, assist, ...items] of rows) {
        expect(rank > previousRank && rank <= 10 && Number.isInteger(rank)).toBe(true);
        previousRank = rank;
        expect([battles, damage, assist].every(v => Number.isInteger(v) && v >= 0) && battles > 0).toBe(true);
        expect(new Set(items).size === 3 && items.every(item => allowed.includes(item))).toBe(true);
        seen.add(items.sort().join());
      }
      expect(seen.size).toBe(rows.length);
      const result = tankSetup(id);
      expect(result.sampleDate).toBe(loadoutReviewDate);
      for (const { items, sample } of result.builds) {
        if (!sample) continue;
        const row = rows.find(([rank]) => rank === sample.rank);
        expect(row).toEqual([sample.rank, sample.battles, sample.damage, sample.assist, ...[...items].sort()]);
      }
    }
  });

  it('reserves an exact alternative before substituting a similar popular, compatible first set', () => {
    const builds: Build[] = [
      { items: ['vents', 'rammer', 'stabilizer'], reason: 'main' },
      { items: ['optics', 'stabilizer', 'rammer'], reason: 'alternative' },
    ];
    const table: EquipmentTable = [1000,
      [1, 240, 880, 230, 'optics', 'rammer', 'stabilizer'],
      [2, 200, 980, 250, 'rammer', 'stabilizer', 'turbo'],
      [4, 130, 780, 330, 'aiming', 'optics', 'vents'],
      [5, 120, 970, 130, 'hardening', 'rammer', 'vents'],
      [7, 100, 920, 180, 'aiming', 'rammer', 'vents'],
    ];
    const allowed = equipmentTypes.filter(item => item !== 'turbo');
    const [main, alt] = withLoadoutStats(builds, allowed, table);
    expect(main).toEqual({ items: ['vents', 'rammer', 'hardening'], reason: equipmentEffects.hardening,
      sample: { rank: 5, battles: 120, damage: 970, assist: 130 } });
    expect(alt).toEqual({ ...builds[1], sample: { rank: 1, battles: 240, damage: 880, assist: 230 } });
    const onlyOne = withLoadoutStats(builds, allowed, [1000, table[1]]);
    expect(onlyOne).toEqual([builds[0], alt]);
    expect(withLoadoutStats(builds, [], table)).toEqual(builds);
  });

  it('handles autoreloaders, mixed guns, fixed magazines, wheeled scouts and multi-role crews', () => {
    const belier = tankSetup(70209);
    expect(belier.builds[0].items).toEqual(['stabilizer', 'vents', 'aiming']);
    expect(belier.sampleSize).toBe(500000);
    expect(belier.builds[0].sample).toEqual({ rank: 2, battles: 47543, damage: 2476, assist: 547 });
    expect(belier.crew.map(s => s.bonus.map(b => b.role))).toEqual([['radioman'], ['loader'], []]);
    expect(tankSetup(70209, 'unknown', 0)).toEqual(belier);
    const allPerks = (id: number) => tankSetup(id).crew.flatMap(s => [s, ...s.bonus].flatMap(b => b.order));
    for (const id of [70209, 22049, 2929, 1121]) expect(allPerks(id)).not.toContain('Mag Mastery');
    expect(allPerks(11841)).toContain('Mag Mastery');
    expect(tankSetup(58961).crew.map(s => s.bonus.map(b => b.role))).toEqual([['radioman', 'gunner'], ['loader']]);
    expect(tankSetup(57153).crew[0].bonus).toHaveLength(3);
    expect(vehicleEquipment.get(17985)).not.toContain('turbo');
    expect(vehicleEquipment.get(17985)).not.toContain('binoculars');
    expect(tankSetup(17985).builds.flatMap(b => b.items)).not.toContain('vision');
  });

  it('uses public restrictions and crew independently without modifying the offline role guide', () => {
    const original = tankSetup(70209);
    const restricted = tankSetup(70209, 'mediumTank', 10, { equipment: [] });
    expect(restricted.builds).toEqual([]);
    expect(restricted.crew).toEqual(original.crew);
    const limited = tankSetup(70209, 'mediumTank', 10, { equipment: ['optics', 'stabilizer', 'vents'] });
    expect(limited.builds.map(b => b.items)).toEqual([['stabilizer', 'vents', 'optics']]);
    expect(limited.sampleSize).toBeUndefined();
    expect(limited.sampleDate).toBeUndefined();
    const updated = tankSetup(70209, 'mediumTank', 10, { crew: [['driver']] });
    expect(updated.crew.map(s => s.role)).toEqual(['driver']);
    expect(updated.builds).toEqual(original.builds);
    expect(tankSetup(70209)).toEqual(original);
    expect(tankSetup(70209, 'mediumTank', 8).builds).toEqual([]);
    expect(tankSetup(70209, 'lightTank', 10).crew).toEqual([]);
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
