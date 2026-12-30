import fs from 'node:fs';
import path from 'node:path';
import { crc32 } from 'node:zlib';

// The client uses stored ZIP members in .pkg and in each terrain chunk.
// Read only requested slices. No package is unpacked on disk.
type Slice = (start: number, size: number) => Buffer;
export function archive(size: number, read: Slice, wanted?: ReadonlyMap<string, unknown>) {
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
    if (n < 256) {
      const name = dir.toString('utf8', i + 46, i + 46 + n);
      if (!wanted || wanted.has(name)) files.set(name, i);
    }
    i += 46 + n + dir.readUInt16LE(i + 30) + dir.readUInt16LE(i + 32);
  }
  return (key: string, limit = 4 * 1024 * 1024) => {
    const i = files.get(key);
    if (i == null || dir.readUInt16LE(i + 10) !== 0) throw Error('Missing package entry');
    const at = dir.readUInt32LE(i + 42), length = dir.readUInt32LE(i + 20);
    const header = read(at, 30);
    const first = at + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (header.readUInt32LE() !== 0x04034b50 || length > limit || first + length > offset)
      throw Error('Invalid member');
    const data = read(first, length);
    if (crc32(data) !== dir.readUInt32LE(i + 16)) throw Error('Corrupt package entry');
    return data;
  };
}

export function withPackage<T>(folder: string, key: string, use: (load: ReturnType<typeof archive>) => T, wanted?: ReadonlyMap<string, unknown>) {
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
    }, wanted));
  } finally { fs.closeSync(fd); }
}
