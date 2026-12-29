import fs from 'node:fs';
import path from 'node:path';
import { crc32, inflateSync } from 'node:zlib';
import type { BattleMap } from '../../../shared/types/battle-map';
import type { Position } from './analysis';
import { nearbyRock, rockModels, rockPoints } from './rocks';

// The client uses stored ZIP members in .pkg and in each terrain chunk.
// Read only requested slices. No package is unpacked on disk.
type Slice = (start: number, size: number) => Buffer;
function archive(size: number, read: Slice) {
  const end = read(size - 22, 22);
  if (end.readUInt32LE() !== 0x06054b50 || end.readUInt16LE(20)) throw Error('Unsupported directory');
  const bytes = end.readUInt32LE(12);
  const offset = end.readUInt32LE(16);
  if (bytes > 16 * 1024 * 1024 || offset + bytes > size - 22) throw Error('Invalid directory');
  const dir = read(offset, bytes);
  const files = new Map<string, number>();
  for (let i = 0; i < bytes;) {
    if (dir.readUInt32LE(i) !== 0x02014b50) throw Error('Invalid entry');
    const n = dir.readUInt16LE(i + 28);
    if (n < 256) files.set(dir.toString('utf8', i + 46, i + 46 + n), i);
    i += 46 + n + dir.readUInt16LE(i + 30) + dir.readUInt16LE(i + 32);
  }
  return (key: string, limit = 4 * 1024 * 1024) => {
    const i = files.get(key);
    if (i == null || dir.readUInt16LE(i + 10) !== 0) throw Error('Missing map entry');
    const at = dir.readUInt32LE(i + 42), length = dir.readUInt32LE(i + 20);
    const header = read(at, 30);
    const first = at + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (header.readUInt32LE() !== 0x04034b50 || length > limit || first + length > offset)
      throw Error('Invalid member');
    const data = read(first, length);
    if (crc32(data) !== dir.readUInt32LE(i + 16)) throw Error('Corrupt map entry');
    return data;
  };
}

function withPackage<T>(folder: string, key: string, use: (load: ReturnType<typeof archive>) => T) {
  const file = path.join(folder, key + '.pkg');
  if (!fs.lstatSync(file).isFile()) throw Error('Invalid package');
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    return use(archive(size, (start, length) => {
      if (start < 0 || start + length > size) throw Error('Invalid offset');
      const buf = Buffer.alloc(length);
      if (fs.readSync(fd, buf, 0, length, start) !== length) throw Error('Incomplete file');
      return buf;
    }));
  } finally { fs.closeSync(fd); }
}

// BigWorld packed XML. Follow a short, fixed path through the field table.
function packedValue(xml: Buffer, ...keys: string[]) {
  if (xml.readUInt32LE() !== 0x62a14e45) throw Error('Unknown arena format');
  const last = xml.indexOf(Buffer.from([0, 0]), 5);
  if (last < 6 || last > 65536) throw Error('Missing field names');
  const names = xml.toString('utf8', 5, last).split('\0');
  let section = xml.subarray(last + 2);
  let kind = 0;
  for (const key of keys) {
    if (kind) throw Error('Missing nested field');
    const count = section.readUInt16LE(), base = 6 + count * 6;
    let start = section.readUInt32LE(2) & 0x0fffffff;
    let found = false;
    for (let i = 6; i < base; i += 6) {
      const entry = section.readUInt32LE(i + 2), end = entry & 0x0fffffff;
      if (base + end > section.length || end < start) throw Error('Bad field length');
      if (names[section.readUInt16LE(i)] === key) {
        kind = entry >>> 28;
        section = section.subarray(base + start, base + end);
        found = true;
        break;
      }
      start = end;
    }
    if (!found) throw Error('Unknown field');
  }
  return { kind, section };
}

export function field(xml: Buffer, ...keys: string[]) {
  const { kind, section } = packedValue(xml, ...keys);
  if (kind === 3 && section.length % 4 === 0)
    return Array.from({ length: section.length / 4 }, (_, i) => section.readFloatLE(i * 4));
  return section.toString().trim().split(/\s+/).map(Number);
}

// Most tanks in a battle are absent from the player's cached encyclopedia.
// Read the class only, from the exact roster tag in the installed vehicle list.
export function vehicleClasses(load: ReturnType<typeof archive>) {
  const lists = new Map<string, Buffer | null>();
  return (key: string) => {
    const match = /^([a-z]{2,12}):([A-Za-z0-9_.-]{1,96})$/.exec(key);
    if (!match) return;
    const [, nation, tag] = match;
    if (!lists.has(nation)) {
      try { lists.set(nation, load('scripts/item_defs/vehicles/' + nation + '/list.xml', 256 * 1024)); }
      catch { lists.set(nation, null); }
    }
    const xml = lists.get(nation);
    if (!xml) return;
    try {
      const { kind, section } = packedValue(xml, tag, 'tags');
      if (kind !== 1 || section.length > 4096) return;
      const types = section.toString().split(/\s+/).filter(t => /^(lightTank|mediumTank|heavyTank|AT-SPG|SPG)$/.test(t));
      if (types.length === 1) return types[0];
    } catch { /* Missing or unfamiliar class keeps the marker generic. */ }
  };
}

export interface Bounds { left: number; top: number; size: number }
export type Elevation = (x: number, z: number) => number | undefined;
export interface MapFiles {
  bounds: Bounds;
  bases?: BattleMap['bases'];
  vehicleClass?: (key: string) => string | undefined;
  background?: Uint8Array;
  elevation?: Elevation;
  rocks?: (at: Position, from: Position) => Position | undefined;
}

function standardBases(xml: Buffer, bounds: Bounds): BattleMap['bases'] {
  const base = (team: string) => {
    const [x, z] = field(xml, 'gameplayTypes', 'ctf', 'teamBasePositions', team, 'position1');
    return { x: (x - bounds.left) / bounds.size, y: (bounds.top - z) / bounds.size };
  };
  try {
    const a = base('team1'), b = base('team2');
    if ([a.x, a.y, b.x, b.y].every(n => n >= 0 && n <= 1) && Math.hypot(a.x - b.x, a.y - b.y) >= .35)
      return [a, b];
  } catch { /* Optional, and absent on some maps. */ }
}

export function readBounds(xml: Buffer): Bounds {
  const [left, bottom] = field(xml, 'boundingBox', 'bottomLeft');
  const [right, top] = field(xml, 'boundingBox', 'upperRight');
  const size = right - left;
  if (![left, bottom, right, top].every(v => Number.isFinite(v) && Math.abs(v) <= 4000) ||
      size !== top - bottom || size < 200 || size > 4000) throw Error('Invalid bounds');
  return { left, top, size };
}

// Raw 512px DXT1 minimaps. Larger maps are downsampled during conversion.
export function minimap(dds: Buffer) {
  const size = dds.readUInt32LE(12);
  if (dds.toString('ascii', 0, 4) !== 'DDS ' || dds.toString('ascii', 84, 88) !== 'DXT1' ||
      ![512, 1024, 1536].includes(size) || size !== dds.readUInt32LE(16) || dds.length < 128 + size * size / 2)
    throw Error('Unsupported minimap');
  const colour = (n: number) => [(n >> 11) * 255 / 31, ((n >> 5) & 63) * 255 / 63, (n & 31) * 255 / 31];
  const rgba = new Uint8ClampedArray(512 * 512 * 4);
  const scale = size / 512;
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = x * scale, v = y * scale;
      const at = 128 + ((v >> 2) * (size / 4) + (u >> 2)) * 8;
      const a = dds.readUInt16LE(at), b = dds.readUInt16LE(at + 2);
      const c = (dds[at + 4 + (v & 3)] >> ((u & 3) * 2)) & 3;
      const p = colour(a), q = colour(b), i = (y * 512 + x) * 4;
      const mix = c < 2 ? c : a > b ? (c - 1) / 3 : .5;
      for (let j = 0; j < 3; j++) rgba[i + j] = p[j] * (1 - mix) + q[j] * mix;
      rgba[i + 3] = a <= b && c === 3 ? 0 : 255;
    }
  }
  return new Uint8Array(rgba.buffer);
}

// The terrain's RGBA pixels encode signed millimetres, not display colours.
// Preserve all four channels, including alpha. Only 69x69, 8-bit, non-interlaced
// tiles with a two-sample border are used.
export function heightTile(raw: Buffer) {
  const width = 69, stride = width * 4;
  if (raw.toString('ascii', 0, 3) !== 'hmp' || raw.readUInt32LE(16) !== 4 ||
      raw.toString('ascii', 32, 36) !== 'gnpq' || raw.readUInt32BE(52) !== width ||
      raw.readUInt32BE(56) !== width || raw.readUInt16BE(60) !== 0x0806 || raw[64]) throw Error('Unknown terrain');
  const blocks: Buffer[] = [];
  for (let i = 44; i + 12 <= raw.length;) {
    const n = raw.readUInt32BE(i);
    if (i + 12 + n > raw.length) throw Error('Invalid height data');
    if (raw.toString('ascii', i + 4, i + 8) === 'IDAT') blocks.push(raw.subarray(i + 8, i + 8 + n));
    i += n + 12;
  }
  const bytes = width * (stride + 1);
  const data = inflateSync(Buffer.concat(blocks), { maxOutputLength: bytes });
  if (data.length !== bytes) throw Error('Incomplete terrain');
  const out = Buffer.alloc(stride * width);
  for (let y = 0; y < width; y++) {
    const filter = data[y * (stride + 1)];
    if (filter > 4) throw Error('Invalid PNG filter');
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= 4 ? out[i - 4] : 0, b = y ? out[i - stride] : 0, c = y && x >= 4 ? out[i - stride - 4] : 0;
      const da = Math.abs(b - c), db = Math.abs(a - c), dc = Math.abs(a + b - 2 * c);
      const paeth = da <= db && da <= dc ? a : db <= dc ? b : c;
      const diff = filter === 4 ? paeth : filter === 3 ? (a + b) >> 1 : filter === 2 ? b : filter === 1 ? a : 0;
      out[i] = data[i + y + 1] + diff;
    }
  }
  const min = raw.readFloatLE(20), max = raw.readFloatLE(24);
  if (!(min >= -2000 && max <= 2000 && min <= max)) throw Error('Invalid terrain range');
  return (x: number, z: number) => {
    const h = out.readInt32LE(((z + 2) * width + x + 2) * 4) / 1000;
    if (h < min - .01 || h > max + .01) throw Error('Height outside range');
    return h;
  };
}

function terrain(map: string, load: (key: string) => Buffer): Elevation {
  const [size] = field(load('spaces/' + map + '/space.settings'), 'chunkSize');
  if (size !== 100) throw Error('Unsupported terrain scale');
  const tiles = new Map<string, ReturnType<typeof heightTile> | null>();
  const hex = (n: number) => (n & 65535).toString(16).padStart(4, '0');
  return (x, z) => {
    const i = Math.floor(x / size), j = Math.floor(z / size), key = hex(i) + hex(j);
    try {
      if (!tiles.has(key)) {
        if (tiles.size >= 100) return;
        const chunk = load('spaces/' + map + '/' + key + 'o.cdata_processed');
        const read = archive(chunk.length, (start, n) => chunk.subarray(start, start + n));
        tiles.set(key, heightTile(read('terrain2/heights')));
      }
      const tile = tiles.get(key);
      if (!tile) return;
      const u = 64 * (x / size - i), v = 64 * (z / size - j);
      const a = Math.floor(u), b = Math.floor(v);
      const row = (n: number) => tile(a, n) * (a + 1 - u) + tile(a + 1, n) * (u - a);
      return row(b) * (b + 1 - v) + row(b + 1) * (v - b);
    } catch { tiles.set(key, null); }
  };
}

// Lazy per-recording lookup. Only a verified direction on an exact map build
// needs the scene. A missing or newer asset must leave the replay usable.
function rockLookup(folder: string, map: string, local: ReturnType<typeof archive>, ground: Elevation) {
  let points: ReturnType<typeof rockPoints> | undefined;
  return (at: Position, from: Position) => {
    if (!points) {
      points = [];
      try {
        const models = rockModels(local('spaces/' + map + '/space.bin', 64 * 1024 * 1024));
        if (!models.length || models.length > 64) return;
        const loaded = new Set<string>();
        const collect = (load: ReturnType<typeof archive>) => {
          const batch = rockPoints(models, key => {
            if (loaded.has(key)) return;
            try {
              const data = load(key);
              loaded.add(key);
              return data;
            } catch { return; }
          });
          if (points!.length + batch.length > 50000) throw Error('Too many rock samples');
          points!.push(...batch);
        };
        collect(local);
        const packages = fs.readdirSync(folder).filter(n => /^shared_content(?:_sandbox)?-part[1-9]\.pkg$/.test(n)).sort();
        for (const name of packages) {
          if (loaded.size === models.length) break;
          withPackage(folder, name.slice(0, -4), collect);
        }
      } catch { points = []; }
    }
    return nearbyRock(points, ground, at, from);
  };
}

export function withMap<T>(replayDir: string, map: string, use: (data: MapFiles) => T): T {
  if (!/^[0-9]{2,4}_[a-zA-Z0-9_]{1,64}$/.test(map)) throw Error('Invalid arena name');
  const folder = path.resolve(replayDir, '..', 'res', 'packages');
  return withPackage(folder, 'scripts', scripts => {
    const xml = scripts('scripts/arena_defs/' + map + '.xml');
    const bounds = readBounds(xml);
    const files: MapFiles = { bounds, bases: standardBases(xml, bounds), vehicleClass: vehicleClasses(scripts) };
    return withPackage(folder, map, load => {
      try { files.background = minimap(load('spaces/' + map + '/mmap.dds')); } catch { /* use grid */ }
      try { files.elevation = terrain(map, load); } catch { /* no terrain assessment */ }
      if (files.elevation) files.rocks = rockLookup(folder, map, load, files.elevation);
      return use(files);
    });
  });
}
