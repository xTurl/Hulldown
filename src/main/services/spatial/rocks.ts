import { crc32 } from 'node:zlib';
import type { Position } from './analysis';
import type { Elevation } from './map-files';

type Vec = [number, number, number];
interface Model { path: string; bounds: number[]; transforms: number[][] }
interface Core { centre: Vec; radius: number }
const floats = (data: Buffer, offset: number, count: number) =>
  Array.from({ length: count }, (_, i) => data.readFloatLE(offset + i * 4));

// See docs/replay-evidence.md for supported scene and collision formats.
// Only join a placed instance to its collision resource by the exact model path.
export function rockModels(space: Buffer) {
  const count = space.readUInt32LE(20);
  if (space.toString('ascii', 0, 4) !== 'BWTB' || space.readUInt32LE(4) !== 1 || count > 64) return [];
  function section(tag: string, version: number) {
    for (let i = 24; i < 24 + count * 24; i += 24) {
      if (space.toString('ascii', i, i + 4) !== tag || space.readUInt32LE(i + 4) !== version) continue;
      const offset = Number(space.readBigUInt64LE(i + 8)), length = Number(space.readBigUInt64LE(i + 16));
      if (offset + length > space.length) break;
      return space.subarray(offset, offset + length);
    }
    throw Error('Unsupported scene');
  }
  function vectors(data: Buffer, sizes: number[]) {
    let pos = 0;
    return sizes.map(stride => {
      const n = data.readUInt32LE(pos + 4);
      if (data.readUInt32LE(pos) !== stride || n > 65536 || pos + 8 + n * stride > data.length)
        throw Error('Invalid scene vector');
      pos += 8 + n * stride;
      return data.subarray(pos - n * stride, pos);
    });
  }
  const strings = section('BWST', 2);
  const [table] = vectors(strings, [12]);
  const start = table.length + 12;
  const paths = new Map<number, string>();
  for (let i = 0; i < table.length; i += 12) {
    const at = start + table.readUInt32LE(i + 4), size = table.readUInt32LE(i + 8);
    if (size > 240 || strings[at + size] !== 0) continue;
    const path = strings.toString('utf8', at, at + size);
    if (/^content\/Environment\/[\w-]+\/normal\/lod0\/(?:[\w-]+_)?(?:rocks?|cliff|stones)(?:_[\w-]+)?\.primitives$/i.test(path))
      paths.set(table.readUInt32LE(i), path.replace(/\.primitives$/i, '.havok'));
  }
  const [, , records] = vectors(section('BSMO', 3), [8, 4, 36]);
  const [matrices, , , refs] = vectors(section('BSMI', 3), [64, 8, 4, 8]);
  if (matrices.length !== refs.length * 8) return [];
  const models = new Map<number, Model>();
  for (let i = 0; i < refs.length; i += 8) {
    const row = refs.readUInt32LE(i) * 36;
    if (refs.readUInt32LE(i + 4) !== 1 || row + 36 > records.length) continue;
    const path = paths.get(records.readUInt32LE(row + 24));
    if (!path) continue;
    const m = floats(matrices, i * 8, 16);
    if (!m.every(Number.isFinite) || m[3] || m[7] || m[11] || m[15] !== 1) continue;
    const model = models.get(row) ?? { path, bounds: floats(records, row, 6), transforms: [] as number[][] };
    model.transforms.push(m);
    models.set(row, model);
  }
  return [...models.values()];
}

// Accept only known Havok 2020.2 type dictionaries. Indices correspond to
// hkFloat3, hkVector4, hknpConvexHull::Face and hkUint8 respectively.
const dictionaries = new Map([
  [4111443310, [136, 72, 177, 52]],
  [4118838206, [140, 72, 195, 52]],
  [224802684, [140, 72, 196, 52]],
]);
function block(data: Buffer, tag: string) {
  for (let i = 0; i + 8 <= data.length;) {
    const size = data.readUInt32BE(i) & 0x3fffffff;
    if (size < 8 || i + size > data.length) break;
    if (data.toString('ascii', i + 4, i + 8) === tag) return data.subarray(i + 8, i + size);
    i += size;
  }
  throw Error('Missing collision data');
}

export function rockCores(raw: Buffer, bounds: number[]): Core[] {
  const file = block(raw, 'TAG0');
  if (block(file, 'SDKV').toString() !== '20200200') return [];
  const types = block(file, 'TYPE');
  const ids = dictionaries.get(crc32(block(types, 'TNA1'), crc32(block(types, 'TST1'))));
  if (!ids) return [];
  return convexCores(block(file, 'DATA'), block(block(file, 'INDX'), 'ITEM'), ids, bounds);
}

export function convexCores(data: Buffer, items: Buffer, ids: number[], bounds: number[]): Core[] {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const cores: Core[] = [];
  if (items.length % 12 || items.length > 12 * 8192) return [];
  for (let i = 0; i + 48 <= items.length; i += 12) {
    if (!ids.every((id, j) => (items.readUInt32LE(i + j * 12) & 0xffffff) === id)) continue;
    const verts = items.readUInt32LE(i + 4), n = items.readUInt32LE(i + 8);
    const planes = items.readUInt32LE(i + 16), faces = items.readUInt32LE(i + 20);
    if (n < 4 || n > 256 || faces < 4 || faces > 512 || faces !== items.readUInt32LE(i + 32) ||
        verts + n * 12 > planes || planes + faces * 16 > data.length || cores.length >= 256) return [];
    const centre: Vec = [0, 0, 0];
    for (let v = 0; v < n; v++) {
      for (let j = 0; j < 3; j++) {
        const value = data.readFloatLE(verts + v * 12 + j * 4);
        centre[j] += value / n;
        box[j] = Math.min(box[j], value);
        box[j + 3] = Math.max(box[j + 3], value);
      }
    }
    // Require a point inside every plane of this convex part. Its distance
    // to the nearest plane bounds how much solid geometry surrounds it.
    let radius = Infinity;
    for (let f = 0; f < faces; f++) {
      const [x, y, z, w] = floats(data, planes + f * 16, 4);
      if (!(Math.abs(Math.hypot(x, y, z) - 1) < .01)) return [];
      radius = Math.min(radius, -(x * centre[0] + y * centre[1] + z * centre[2] + w));
    }
    if (radius > 0) cores.push({ centre, radius });
  }
  return box.every((v, j) => Math.abs(v - bounds[j]) < .2) ? cores : [];
}

export function rockPoints(models: Model[], load: (path: string) => Buffer | undefined) {
  const points: Vec[] = [];
  for (const { path, transforms, bounds } of models) {
    const raw = load(path);
    if (!raw) continue;
    const cores = rockCores(raw, bounds);
    for (const m of transforms) {
      // Only use uniform scales and orthogonal axes for the radius check.
      const scale = Math.hypot(m[0], m[1], m[2]);
      if (scale < .1 || scale > 10 || [0, 4, 8].some(i =>
        Math.abs(Math.hypot(m[i], m[i + 1], m[i + 2]) / scale - 1) > .01 ||
        [4, 8].some(j => j > i && Math.abs(m[i] * m[j] + m[i + 1] * m[j + 1] + m[i + 2] * m[j + 2]) > .01 * scale * scale))) continue;
      for (const { centre: [x, y, z], radius } of cores) {
        if (radius * scale < .65) continue;
        const axis = (i: number) => x * m[i] + y * m[i + 4] + z * m[i + 8] + m[i + 12];
        points.push([axis(0), axis(1), axis(2)]);
        if (points.length > 50000) throw Error('Too many rock samples');
      }
    }
  }
  return points;
}

// A map landmark beside the incoming direction. No inference about shell
// blocking, destructible state or whether another position was reachable.
export function nearbyRock(points: Vec[], ground: Elevation, at: Position, from: Position): Position | undefined {
  const [t, x, y, z] = at;
  const dx = from[1] - x, dz = from[3] - z, range = Math.hypot(dx, dz);
  const base = ground(x, z);
  if (range < 35 || base == null || Math.abs(base - y) > .7) return;
  let best: Position | undefined, nearest = 25;
  for (const [px, py, pz] of points) {
    const a = px - x, b = pz - z;
    if (Math.abs(a) > nearest || Math.abs(b) > nearest || py < y + 1 || py > y + 4) continue;
    const forward = (a * dx + b * dz) / range;
    const side = Math.abs(a * dz - b * dx) / range;
    const distance = Math.hypot(a, b);
    if (forward < 3 || side < 4 || side > 14 || distance >= nearest) continue;
    const floor = ground(px, pz);
    if (floor == null || !(py - floor >= 1)) continue;
    best = [t, px, py, pz];
    nearest = distance;
  }
  return best;
}
