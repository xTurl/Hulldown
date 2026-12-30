import type { Bounds } from './map-files';

// Keep the full resolution of the game's tactical layer.
export function minimap(dds: Buffer) {
  const size = dds.readUInt32LE(12);
  if (dds.toString('ascii', 0, 4) !== 'DDS ' || dds.toString('ascii', 84, 88) !== 'DXT1' ||
      ![512, 1024, 1536].includes(size) || size !== dds.readUInt32LE(16) || dds.length < 128 + size * size / 2)
    throw Error('Unsupported minimap');
  const colour = (n: number) => [(n >> 11) * 255 / 31, ((n >> 5) & 63) * 255 / 63, (n & 31) * 255 / 31];
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = 128 + ((y >> 2) * (size / 4) + (x >> 2)) * 8;
      const a = dds.readUInt16LE(at), b = dds.readUInt16LE(at + 2);
      const c = (dds[at + 4 + (y & 3)] >> ((x & 3) * 2)) & 3;
      const p = colour(a), q = colour(b), i = (y * size + x) * 4;
      const mix = c < 2 ? c : a > b ? (c - 1) / 3 : .5;
      for (let j = 0; j < 3; j++) rgba[i + j] = p[j] * (1 - mix) + q[j] * mix;
      rgba[i + 3] = a <= b && c === 3 ? 0 : 255;
    }
  }
  return new Uint8Array(rgba.buffer);
}

// DXT5 stores alpha separately. Only the RGB luminance describes the ground.
function luminance(dds: Buffer, offset: number, size: number) {
  const light = (n: number) => (n >> 11) * (54 / 31) + ((n >> 5) & 63) * (183 / 63) + (n & 31) * (18 / 31);
  const result = new Uint8Array(size * size);
  const palette = new Uint8ClampedArray(4);
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4, offset += 16) {
      const a = light(dds.readUInt16LE(offset + 8)), b = light(dds.readUInt16LE(offset + 10));
      palette[0] = a;
      palette[1] = b;
      palette[2] = (2 * a + b) / 3;
      palette[3] = (a + 2 * b) / 3;
      for (let j = 0; j < 4; j++) {
        const row = dds[offset + 12 + j];
        const start = (y + j) * size + x;
        for (let i = 0; i < 4; i++) result[start + i] = palette[(row >> (i * 2)) & 3];
      }
    }
  }
  return sampler(result, size);
}

function sampler(result: Uint8Array | Float32Array, size: number) {
  return (u: number, v: number) => {
    const x = Math.max(0, Math.min(size - 1, u * size - .5));
    const y = Math.max(0, Math.min(size - 1, v * size - .5));
    const i = Math.min(size - 2, Math.floor(x)), j = Math.min(size - 2, Math.floor(y));
    const k = j * size + i, dx = x - i, dy = y - j;
    return (result[k] * (1 - dx) + result[k + 1] * dx) * (1 - dy)
      + (result[k + size] * (1 - dx) + result[k + size + 1] * dx) * dy;
  };
}

// Global ground textures can contain flat white or black patches meant to be
// covered by 3D scenery. The average mip also bleeds these into nearby ground.
// Check each mip cell against the underlying DXT blocks and fade out the whole
// neighbourhood of large discontinuities, including the halo around the patch.
function detailMask(detail: ReturnType<typeof sampler>, average: ReturnType<typeof sampler>, size: number) {
  const weights = new Float32Array(size * size).fill(1);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let peak = 0;
      for (let j = 0; j < 8; j++) {
        const v = (y + (j + .5) / 8) / size;
        for (let i = 0; i < 8; i++) {
          const u = (x + (i + .5) / 8) / size;
          peak = Math.max(peak, Math.abs(detail(u, v) - average(u, v)));
        }
      }
      if (peak <= 40) continue;
      const weight = Math.max(0, (72 - peak) / 32);
      for (let b = Math.max(0, y - 1); b <= Math.min(size - 1, y + 1); b++) {
        for (let a = Math.max(0, x - 1); a <= Math.min(size - 1, x + 1); a++) {
          const index = b * size + a;
          weights[index] = Math.min(weights[index], weight);
        }
      }
    }
  }
  return sampler(weights, size);
}

// Resample the minimap in two cubic passes to keep the outlines of buildings
// and impassable terrain independent of the ground texture.
function expand(source: Uint8Array, width: number) {
  // A row becomes a column in each pass. The second pass restores orientation.
  function pass(data: Uint8Array | Uint8ClampedArray, height: number) {
    const out = new Uint8ClampedArray(width * height * 4);
    for (let x = 0; x < width; x++) {
      const at = (x + .5) * 512 / width - .5, j = Math.floor(at), t = at - j;
      const a = -.5 * t * (1 - t) ** 2, d = -.5 * t * t * (1 - t);
      const b = 1 - 2.5 * t * t + 1.5 * t ** 3, c = 1 - a - b - d;
      const x0 = Math.max(0, j - 1) * 4, x1 = Math.max(0, j) * 4;
      const x2 = Math.min(511, j + 1) * 4, x3 = Math.min(511, j + 2) * 4;
      let dest = x * height * 4;
      for (let y = 0; y < height; y++) {
        for (let ch = 0; ch < 4; ch++) {
          const k = y * 512 * 4 + ch;
          out[dest++] = data[k + x0] * a + data[k + x1] * b + data[k + x2] * c + data[k + x3] * d;
        }
      }
    }
    return out;
  }
  return pass(pass(source, 512), width);
}

/** The terrain covers the whole space, including chunks outside the playable square. */
export function detailedMap(base: Uint8Array, texture: Buffer, space: Bounds, arena: Bounds) {
  // The 128px mip provides the local average colour of the 4096px ground.
  const size = 4096, mip = 128;
  let offset = 128;
  for (let level = size; level > mip; level /= 2) offset += level * level;
  if (base.length !== 512 * 512 * 4 || texture.length < offset + mip * mip ||
      texture.toString('ascii', 0, 4) !== 'DDS ' || texture.toString('ascii', 84, 88) !== 'DXT5' ||
      texture.readUInt32LE(4) !== 124 || texture.readUInt32LE(76) !== 32 ||
      texture.readUInt32LE(12) !== size || texture.readUInt32LE(16) !== size || texture.readUInt32LE(28) < 6)
    throw Error('Unsupported terrain texture');
  const u = (arena.left - space.left) / space.size, v = (space.top - arena.top) / space.size;
  const span = arena.size / space.size;
  if (!(span > 0 && u >= 0 && v >= 0 && u + span <= 1 && v + span <= 1)) throw Error('Arena outside terrain');
  const detail = luminance(texture, 128, size), local = luminance(texture, offset, mip);
  const mask = detailMask(detail, local, mip);
  const width = 2048, pixels = expand(base, width);
  // Green approximates lightness on the tactical layer. Keep a single channel
  // for the contrast pass so that neighbouring pixels are read before blending.
  const light = new Uint8Array(width * width);
  for (let i = 0; i < light.length; i++) light[i] = pixels[4 * i + 1];
  for (let y = 0; y < width; y++) {
    const ty = v + (y + .5) * span / width;
    for (let x = 0; x < width; x++) {
      const tx = u + (x + .5) * span / width;
      const k = y * width + x, i = k * 4;
      // Add only local detail from the terrain, keeping the minimap's colours
      // and attenuating the texture over dark obstacle markings and water.
      const strength = Math.min(1, pixels[i] / 100) * mask(tx, ty);
      const difference = detail(tx, ty) - local(tx, ty);
      const delta = strength * 1.5 * difference / (1 + (difference / 32) ** 2);
      // Restore local contrast lost when scaling the tactical outlines.
      const contrast = x < 2 || y < 2 || x >= width - 2 || y >= width - 2 ? 0
        : light[k] - (light[k - 2] + light[k + 2] + light[k - width * 2] + light[k + width * 2]) / 4;
      const change = delta + Math.max(-12, Math.min(12, contrast * .65));
      for (let c = 0; c < 3; c++) pixels[i + c] += change;
    }
  }
  return new Uint8Array(pixels.buffer);
}
