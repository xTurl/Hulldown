import { describe, expect, it, vi } from 'vitest';
import { archive } from '../main/services/wot-package';
import { pack } from './game-package-fixture';

describe('local game packages', () => {
  it('reads a terrain member from a nested chunk while leaving unrequested files alone', async () => {
    const heights = Buffer.from([1, 0, 3, 0]);
    const chunk = await pack({ 'terrain2/heights': heights });
    const skipped = Buffer.alloc(4096, 0x5a);
    const pkg = await pack({ 'other.cdata': skipped, 'map.cdata': chunk });
    const read = vi.fn((start: number, size: number) => pkg.subarray(start, start + size));
    const load = archive(pkg.length, read, new Map([['map.cdata', true]]));
    expect(() => load('other.cdata')).toThrow();
    const data = load('map.cdata', chunk.length);
    const terrain = archive(data.length, (start, size) => data.subarray(start, start + size));
    expect(terrain('terrain2/heights')).toEqual(heights);
    // The first file precedes the requested chunk, even during directory lookup.
    const other = pkg.indexOf(skipped);
    expect(other).toBeGreaterThan(0);
    for (const [start, size] of read.mock.calls) {
      expect(start + size <= other || start >= other + skipped.length).toBe(true);
    }
  });

  it.each([
    { reason: 'compressed', compress: true, limit: 512 },
    { reason: 'oversized', compress: false, limit: 511 },
  ])('rejects $reason entries before reading their payloads', async ({ compress, limit }) => {
    const data = Buffer.alloc(512, 7);
    const pkg = await pack({ entry: data }, compress);
    const read = vi.fn((start: number, size: number) => pkg.subarray(start, start + size));
    const load = archive(pkg.length, read);
    read.mockClear();
    expect(() => load('entry', limit)).toThrow();
    const payload = 30 + Buffer.byteLength('entry') + pkg.readUInt16LE(28);
    for (const [start, size] of read.mock.calls) expect(start + size).toBeLessThanOrEqual(payload);
    if (!compress) expect(load('entry', data.length)).toEqual(data);
  });

  it.each([
    { reason: 'outside the file', bytes: 100, available: 99 },
    { reason: 'above the 16 MiB limit', bytes: 16 * 1024 * 1024 + 1, available: 16 * 1024 * 1024 + 1 },
  ])('refuses a directory $reason before reading it', async ({ bytes, available }) => {
    const pkg = await pack({ entry: Buffer.from('ok') });
    // Simulate the package using only the ZIP end record and a declared file size.
    const end = pkg.subarray(-22);
    end.writeUInt32LE(bytes, 12);
    const offset = end.readUInt32LE(16);
    const size = offset + available + end.length;
    const read = vi.fn(() => end);
    expect(() => archive(size, read)).toThrow();
    expect(read.mock.calls).toEqual([[size - end.length, end.length]]);
  });
});
