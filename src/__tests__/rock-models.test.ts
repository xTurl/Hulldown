import { describe, expect, it } from 'vitest';
import { convexCores, nearbyRock, rockCores, coverModels, coverTest } from '../main/services/spatial/rocks';
import type { Position } from '../main/services/spatial/analysis';

function words(...values: number[]) {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeUInt32LE(v, 4 * i));
  return b;
}
function floats(...values: number[]) {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeFloatLE(v, 4 * i));
  return b;
}

const bounds = [-1, -1, -1, 1, 1, 1];
function scene(name = 'Test_Rock_01', active = 1) {
  const path = Buffer.from('content/Environment/Test/normal/lod0/' + name + '.primitives');
  const sections: Record<string, Buffer> = {
    BWST: Buffer.concat([words(12, 1, 15, 0, path.length, path.length + 1), path, Buffer.alloc(1)]),
    BSMO: Buffer.concat([words(8, 0, 4, 0, 36, 1), floats(...bounds), words(15, 0, 0)]),
    BSMI: Buffer.concat([words(64, 1), floats(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 20, 1, -50, 1),
      words(8, 0, 4, 0, 8, 1, 0, active)]),
  };
  const header = Buffer.alloc(96);
  header.write('BWTB');
  header.writeUInt32LE(1, 4);
  header.writeUInt32LE(3, 20);
  let offset = header.length;
  Object.entries(sections).forEach(([name, data], index) => {
    const i = 24 * (index + 1);
    header.write(name, i);
    header.writeUInt32LE(index ? 3 : 2, i + 4);
    header.writeUInt32LE(offset, i + 8);
    header.writeUInt32LE(data.length, i + 16);
    offset += data.length;
  });
  return Buffer.concat([header, ...Object.values(sections)]);
}

describe('local rock references', () => {
  it('joins the instance, collider and path without treating other models as rocks', () => {
    const rock = coverModels(scene());
    expect(rock).toHaveLength(1);
    expect(rock[0].path).toBe('content/Environment/Test/normal/lod0/Test_Rock_01.havok');
    expect(rock[0].transforms[0].slice(12)).toEqual([20, 1, -50, 1]);
    expect(coverModels(scene('Test_Rocket_01'))).toEqual([]);
    expect(coverModels(scene('Test_Rock_01', 0))).toEqual([]);
    const newer = scene();
    newer.writeUInt32LE(9, 28);
    expect(() => coverModels(newer)).toThrow();
    expect(() => coverModels(scene().subarray(0, 130))).toThrow();
    expect(() => rockCores(Buffer.alloc(10), bounds)).toThrow();
  });
  it('checks only the segment between vehicles against placed, rotated and scaled cover', () => {
    expect(coverTest([])([0, 1, -48], [30, 1, -48])).toBeUndefined();
    const models = coverModels(scene());
    models[0].transforms = [[0, 0, 3, 0, 0, 1, 0, 0, -1, 0, 0, 0, 20, 1, -50, 1]];
    const blocked = coverTest(models);
    expect(blocked([0, 1, -48], [30, 1, -48])).toBe(true);
    expect(blocked([0, 1, -50], [10, 1, -50])).toBe(false);
    expect(blocked([0, 3, -50], [30, 3, -50])).toBe(false);
    expect(blocked([22, 1, -60], [22, 1, -40])).toBe(false);
  });
  it('requires matching bounds and a point inside the hull, even for a recognised vector layout', () => {
    const vertices = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].flatMap(z => [x, y, z])));
    const planes = [1, 0, 0, -1, -1, 0, 0, -1, 0, 1, 0, -1, 0, -1, 0, -1, 0, 0, 1, -1, 0, 0, -1, -1];
    const data = floats(...vertices, ...planes);
    const items = words(1, 0, 8, 2, 96, 6, 3, 192, 6, 4, 216, 24);
    const types = [1, 2, 3, 4];
    expect(convexCores(data, items, types, bounds)).toEqual([{ centre: [0, 0, 0], radius: 1 }]);
    expect(convexCores(data, items, types, bounds.map(v => v * 2))).toEqual([]);
    expect(convexCores(data.subarray(0, 125), items, types, bounds)).toEqual([]);
    data.writeFloatLE(1, 108);
    expect(convexCores(data, items, types, bounds)).toEqual([]);
  });
  it('marks a substantial above-ground point beside the incoming direction, never a distant or buried model', () => {
    const at: Position = [5, 0, 10, 0], from: Position = [4.8, 200, 10, 0];
    const ground = () => 10;
    expect(nearbyRock([[8, 12, 6]], ground, at, from)).toEqual([5, 8, 12, 6]);
    expect(nearbyRock([[8, 12, 0], [-8, 12, 6], [30, 12, 6], [8, 9, 6]], ground, at, from)).toBeUndefined();
    expect(nearbyRock([[8, 12, 6]], x => x ? 12 : 10, at, from)).toBeUndefined();
    expect(nearbyRock([[8, 12, 6]], ground, at, [4.8, 12, 10, 0])).toBeUndefined();
  });
});
