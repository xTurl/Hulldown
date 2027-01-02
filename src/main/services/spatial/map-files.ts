import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { archive, withPackage } from '../wot-package';
import type { BattleMap } from '../../../shared/types/battle-map';
import type { Position } from './analysis';
import { detailedMap, minimap } from './minimap';
import { coverModels, coverTest, nearbyRock, rockPoints } from './rocks';
import { packedValue } from '../packed-xml';

export function field(xml: Buffer, ...keys: string[]) {
  const { kind, section } = packedValue(xml, ...keys);
  if (kind === 3 && section.length % 4 === 0)
    return Array.from({ length: section.length / 4 }, (_, i) => section.readFloatLE(i * 4));
  return section.toString().trim().split(/\s+/).map(Number);
}

// Little-endian GNU message catalogues have a sorted table of original
// strings. Read only the requested model name from its translation table.
function modelName(data: Buffer, key: string) {
  if (data.readUInt32LE() !== 0x950412de || data.readUInt32LE(4) !== 0) return;
  const count = data.readUInt32LE(8), keys = data.readUInt32LE(12), values = data.readUInt32LE(16);
  if (count > 16384 || Math.max(keys, values) + 8 * count > data.length) return;
  const entry = (offset: number) => {
    const length = data.readUInt32LE(offset), start = data.readUInt32LE(offset + 4);
    if (start + length >= data.length || data[start + length] !== 0) throw Error('Invalid vehicle label');
    return data.toString('utf8', start, start + length);
  };
  let low = 0, high = count;
  while (low < high) {
    const mid = (low + high) >>> 1, name = entry(keys + mid * 8);
    if (name < key) low = mid + 1;
    else if (name > key) high = mid;
    else {
      const label = entry(values + mid * 8).trim();
      if (label.length <= 80 && /^[\p{L}\p{M}\p{N}\p{P}\p{Zs}+]+$/u.test(label)) return label;
      return;
    }
  }
}

// Most tanks in a battle are absent from the player's cached encyclopedia.
// The display key can differ from the internal tag and from the nation code.
export function vehicleLookups(load: ReturnType<typeof archive>, catalogue?: (nation: string) => Buffer) {
  const lists = new Map<string, Buffer | null>();
  const text = new Map<string, Buffer | null>();
  function fieldFor(key: string, field: string) {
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
      const { kind, section } = packedValue(xml, tag, field);
      if (kind === 1 && section.length <= 4096) return section.toString();
    } catch { /* Unknown vehicle or optional field. */ }
  }
  const vehicles = new Map<string, { type: string; wheeled: boolean } | undefined>();
  function vehicleInfo(key: string) {
    if (!vehicles.has(key)) {
      const tags = fieldFor(key, 'tags')?.split(/\s+/) ?? [];
      const types = tags.filter(t => /^(lightTank|mediumTank|heavyTank|AT-SPG|SPG)$/.test(t));
      vehicles.set(key, types.length === 1 ? { type: types[0], wheeled: tags.includes('wheeledVehicle') } : undefined);
    }
    return vehicles.get(key);
  }
  return {
    vehicleClass(key: string) {
      return vehicleInfo(key)?.type;
    },
    vehicleWheeled(key: string) {
      return vehicleInfo(key)?.wheeled;
    },
    vehicleName(key: string) {
      if (!catalogue) return;
      const label = /^#([a-z]{2,12})_vehicles:([A-Za-z0-9_.-]{1,128})$/.exec(fieldFor(key, 'userString') ?? '');
      if (!label) return;
      const [, nation, id] = label;
      if (!text.has(nation)) {
        try { text.set(nation, catalogue(nation)); } catch { text.set(nation, null); }
      }
      const data = text.get(nation);
      if (data) {
        try { return modelName(data, id); } catch { /* Fall back to the formatted roster tag. */ }
      }
    },
  };
}

export interface Bounds { left: number; top: number; size: number }
export type Elevation = (x: number, z: number) => number | undefined;
export interface MapFiles {
  bounds: Bounds;
  bases?: BattleMap['bases'];
  vehicleClass?: (key: string) => string | undefined;
  vehicleWheeled?: (key: string) => boolean | undefined;
  vehicleName?: (key: string) => string | undefined;
  background?: Uint8Array;
  zoomBackground?: Uint8Array;
  elevation?: Elevation;
  intersectsCover?: ReturnType<typeof coverTest>;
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

function terrainBounds(settings: Buffer): Bounds {
  const index = (name: string) => {
    const { kind, section } = packedValue(settings, 'bounds', name);
    if (kind !== 2 || ![0, 1, 2, 4].includes(section.length)) throw Error('Unsupported chunk index');
    return section.length ? section.readIntLE(0, section.length) : 0;
  };
  const left = index('minX'), top = index('maxY') + 1, width = index('maxX') + 1 - left;
  if (width <= 0 || width > 40 || width !== top - index('minY')) throw Error('Unsupported terrain bounds');
  return { left: left * 100, top: top * 100, size: width * 100 };
}

function terrain(map: string, load: (key: string) => Buffer, settings: Buffer): Elevation {
  const [size] = field(settings, 'chunkSize');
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

// Share the scene on matching builds. Only verified hits need Havok data.
function sceneLookups(folder: string, map: string, local: ReturnType<typeof archive>, ground: Elevation) {
  let scene: ReturnType<typeof coverModels> | undefined;
  function models() {
    if (!scene) {
      try { scene = coverModels(local('spaces/' + map + '/space.bin', 64 * 1024 * 1024)); }
      catch { scene = []; }
    }
    return scene;
  }
  let test: ReturnType<typeof coverTest> | undefined;
  const intersectsCover: ReturnType<typeof coverTest> = (from, to) => {
    test ??= coverTest(models());
    return test(from, to);
  };
  let points: ReturnType<typeof rockPoints> | undefined;
  const rocks = (at: Position, from: Position) => {
    if (!points) {
      points = [];
      try {
        const rockModels = models().filter(model => model.rock);
        if (!rockModels.length || rockModels.length > 64) return;
        const loaded = new Set<string>();
        const collect = (load: ReturnType<typeof archive>) => {
          const batch = rockPoints(rockModels, key => {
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
          if (loaded.size === rockModels.length) break;
          withPackage(folder, name.slice(0, -4), collect);
        }
      } catch { points = []; }
    }
    return nearbyRock(points, ground, at, from);
  };
  return { rocks, intersectsCover };
}

export function withMap<T>(replayDir: string, map: string, use: (data: MapFiles) => T, catalogue?: (nation: string) => Buffer): T {
  if (!/^[0-9]{2,4}_[a-zA-Z0-9_]{1,64}$/.test(map)) throw Error('Invalid arena name');
  const folder = path.resolve(replayDir, '..', 'res', 'packages');
  return withPackage(folder, 'scripts', scripts => {
    const xml = scripts('scripts/arena_defs/' + map + '.xml');
    const bounds = readBounds(xml);
    const files: MapFiles = { bounds, bases: standardBases(xml, bounds), ...vehicleLookups(scripts, catalogue) };
    return withPackage(folder, map, load => {
      try { files.background = minimap(load('spaces/' + map + '/mmap.dds')); } catch { /* use grid */ }
      try {
        const settings = load('spaces/' + map + '/space.settings');
        files.elevation = terrain(map, load, settings);
        if (files.background?.length === 512 * 512 * 4) {
          const space = terrainBounds(settings);
          const texture = load('spaces/' + map + '/global_AM.dds', 24 * 1024 * 1024);
          files.zoomBackground = detailedMap(files.background, texture, space, bounds);
        }
      } catch { /* Keep the native minimap and any usable elevation data. */ }
      if (files.elevation) Object.assign(files, sceneLookups(folder, map, load, files.elevation));
      return use(files);
    });
  });
}

// A batch needs one overview and coordinate frame, without terrain, model or
// zoom reconstruction. Never combine two internal arenas with the same label.
export function historyField(dir: string, map: string): MapFiles {
  if (!/^[0-9]{2,4}_[a-zA-Z0-9_]{1,64}$/.test(map)) throw Error('Invalid arena name');
  const folder = path.resolve(dir, '..', 'res', 'packages');
  const bounds = withPackage(folder, 'scripts', load => readBounds(load('scripts/arena_defs/' + map + '.xml')));
  let background: Uint8Array | undefined;
  try { background = withPackage(folder, map, load => minimap(load('spaces/' + map + '/mmap.dds'))); }
  catch { /* The sector grid also works without a texture. */ }
  return { bounds, background };
}
