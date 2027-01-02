import { buffer } from 'node:stream/consumers';
import { deflateSync } from 'node:zlib';
import { ZipFile } from 'yazl';

export async function pack(entries: Record<string, Buffer>, compress = false) {
  const zip = new ZipFile();
  const bytes = buffer(zip.outputStream);
  for (const [name, data] of Object.entries(entries)) zip.addBuffer(data, name, { compress });
  zip.end();
  return bytes;
}

// One depression in the first playable sample, immediately after the two-pixel border.
export function terrainTile() {
  const rows = Buffer.alloc(69 * (1 + 69 * 4));
  rows.writeInt32LE(-1500, 2 * 277 + 1 + 8);
  const data = deflateSync(rows);
  const header = Buffer.alloc(77);
  header.write('hmp'); header.writeUInt32LE(4, 16); header.writeFloatLE(-2, 20);
  header.write('gnpq', 32); header.writeUInt32BE(13, 44);
  header.writeUInt32BE(69, 52); header.writeUInt32BE(69, 56); header.writeUInt16BE(0x0806, 60);
  header.writeUInt32BE(data.length, 69); header.write('IDAT', 73);
  return Buffer.concat([header, data, Buffer.alloc(4)]);
}

// Minimal BigWorld packed XML with nested sections, text and small integers.
interface Section { [name: string]: string | number | Section }
export function packedXml(root: Section) {
  const keys: string[] = [];
  function encode(section: Section): Buffer {
    const entries = Object.entries(section);
    const header = Buffer.alloc(6 + 6 * entries.length);
    header.writeUInt16LE(entries.length);
    let end = 0;
    const children = entries.map(([name, value], i) => {
      if (!keys.includes(name)) keys.push(name);
      header.writeUInt16LE(keys.indexOf(name), 6 + 6 * i);
      const kind = typeof value === 'string' ? 1 : typeof value === 'number' ? 2 : 0;
      const data = typeof value === 'number' ? Buffer.from([value & 255, value >> 8])
        : typeof value === 'string' ? Buffer.from(value) : encode(value);
      end += data.length;
      header.writeUInt32LE(end | (kind << 28), 8 + 6 * i);
      return data;
    });
    return Buffer.concat([header, ...children]);
  }
  const body = encode(root);
  return Buffer.concat([Buffer.from('EN\xa1b\0' + keys.join('\0') + '\0\0', 'latin1'), body]);
}

export async function mapPackages() {
  const arena = packedXml({
    boundingBox: { bottomLeft: '-200 -200', upperRight: '200 200' },
    gameplayTypes: { ctf: { teamBasePositions: {
      team1: { position1: '-100 100' }, team2: { position1: '100 -100' },
    } } },
  });
  return {
    scripts: await pack({ 'scripts/arena_defs/01_test.xml': arena }),
    map: await pack({
      'spaces/01_test/space.settings': packedXml({ chunkSize: '100' }),
      'spaces/01_test/ffff0000o.cdata_processed': await pack({ 'terrain2/heights': terrainTile() }),
      'spaces/01_test/00000000o.cdata_processed': Buffer.from('broken chunk'),
    }),
  };
}
