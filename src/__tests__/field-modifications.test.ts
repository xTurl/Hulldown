import { describe, expect, it } from 'vitest';
import { fieldTrees, statNames } from '../renderer/data/field-modifications';
import { fieldVehicleById, fieldVehicles } from '../renderer/data/field-vehicles';
import { tankGuides } from '../renderer/data/tank-setups';
import { fieldGuide, vehicleAdvice } from '../renderer/utils/fieldModifications';
import { tankMatches } from '../renderer/utils/tankMetrics';
import { translator } from '../shared/i18n';
import { fieldIconFallbacks } from '../shared/types/tank-setup';

describe('offline field modifications', () => {
  it('finds the Bélier without a career and keeps the garage order, trade-offs and standard bonuses separate', () => {
    const [tank] = tankMatches(fieldVehicles, 'belier');
    expect(tank).toMatchObject({ tankId: 70209, name: 'AMX 29 Bélier', tier: 10 });
    const guide = fieldGuide(tank.tankId)!;
    expect(guide.byRole).toBe(false);
    expect(guide.rows.map(row => row.options[row.pick].name)).toEqual([
      'Module Durability Increase', 'Improved Sight', 'Anti-Reflective Headlights Coating',
      'New Aiming Gears', 'Injection System Tuning',
    ]);
    const { left, right } = guide.rows[3].options;
    expect(left.effects).toContainEqual(expect.objectContaining({ stat: 'reload', value: -5, beneficial: true }));
    expect(right.effects).toContainEqual(expect.objectContaining({ stat: 'reload', value: 5, beneficial: false }));
    expect(right.effects).toContainEqual(expect.objectContaining({ stat: 'shotBloom', value: -15, beneficial: true }));
    expect(guide.rows[4].options.left.effects[0]).toMatchObject({ value: 2, unit: ' km/h' });
    expect(guide.standard.map(x => [x.stat, x.value])).toEqual([['engine', 3], ['camo', 2]]);
  });

  it('limits the choices by vehicle tier and refuses to guess an unsupported tree', () => {
    for (const id of [2561, 529, 5377]) expect(fieldGuide(id)!.rows.map(r => r.level)).toEqual(['II', 'IV', 'V']);
    expect(fieldGuide(8737)!.rows.map(r => r.level)).toEqual(['II', 'IV', 'V', 'VII']);
    expect(fieldGuide(7169)!.rows.map(r => r.level)).toEqual(['II', 'IV', 'V', 'VII', 'VIII']);
    expect(fieldGuide(7169, 0)).toEqual(fieldGuide(7169));
    for (const tier of [4, 9, 11]) expect(fieldGuide(7169, tier)).toBeUndefined();
    expect(fieldGuide(999999, 10)).toBeUndefined();
  });

  it('uses the vehicle tree for cooled guns and preserves left and right when the class reverses them', () => {
    const ares = fieldGuide(22049)!;
    expect(ares.byRole).toBe(true);
    expect(ares.rows[3].options.left.effects.map(e => e.stat)).toEqual(['cooling', 'aiming', 'shotBloom']);
    expect(ares.rows[0].options.left.effects.map(e => e.stat)).not.toContain('ammoPenalty');
    expect(fieldGuide(7169)!.rows[1].options.left.name).toBe('Parallax Adjustment');
    expect(fieldGuide(8737)!.rows[1].options.right.name).toBe('Parallax Adjustment');
    expect(fieldGuide(3473)!.rows[3].pick).toBe('right');
    expect(fieldGuide(7169)!.rows[3].pick).toBe('left');
  });

  it('covers the built-in equipment guides and checks every catalogue entry, icon and translation', () => {
    expect(fieldVehicleById.size).toBe(fieldVehicles.length);
    expect(new Set(fieldVehicles.map(t => t.role))).toEqual(new Set(Object.keys(fieldTrees)));
    for (const [id, guide] of Object.entries(tankGuides)) {
      expect(fieldGuide(Number(id))).toMatchObject({ tank: { name: guide!.name }, byRole: false });
    }
    const labels = new Set(Object.values(statNames));
    const icons = new Set<string>();
    for (const tree of Object.values(fieldTrees)) {
      labels.add(tree.reason);
      labels.add(tree.role);
      for (const [[left, right, changes], , bonus] of tree.steps) {
        expect(left[0]).not.toBe(right[0]);
        for (const [name, icon] of [left, right]) {
          labels.add(name);
          icons.add(icon);
        }
        expect(Object.values(changes).every(n => Number.isFinite(n) && n !== 0)).toBe(true);
        expect(Object.keys(bonus).length).toBeGreaterThan(0);
      }
    }
    expect(icons).toEqual(new Set(Object.keys(fieldIconFallbacks)));
    for (const { tankId, tier } of fieldVehicles) {
      expect(tier >= 6 && tier <= 10 && Number.isInteger(tier)).toBe(true);
      const guide = fieldGuide(tankId)!;
      expect(guide.standard.every(e => e.beneficial)).toBe(true);
      expect(guide.rows.every(row => row.options[row.pick].effects.some(e => e.beneficial))).toBe(true);
    }
    for (const [id, advice] of Object.entries(vehicleAdvice)) {
      labels.add(advice!.reason);
      const rows = fieldGuide(Number(id))!.rows;
      for (const level of Object.keys(advice!.picks ?? {})) expect(rows.some(row => row.level === level)).toBe(true);
    }
    const pl = translator('pl');
    for (const label of labels) expect(pl(label), label).not.toBe(label);
  });
});
