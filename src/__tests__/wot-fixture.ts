import { deflateSync } from 'node:zlib';

// Minimal synthetic data. Never commit real game files, account IDs or player rosters.
function encode(v: unknown): Buffer {
  if (v === null) return Buffer.from('N');
  if (typeof v === 'number') {
    const b = Buffer.alloc(5);
    b[0] = 0x4a;
    b.writeInt32LE(v, 1);
    return b;
  }
  if (typeof v === 'bigint') {
    const b = Buffer.alloc(10);
    b.set([0x8a, 8]);
    b.writeBigInt64LE(v, 2);
    return b;
  }
  if (Buffer.isBuffer(v)) {
    const head = Buffer.alloc(5);
    head[0] = 0x54;
    head.writeUInt32LE(v.length, 1);
    return Buffer.concat([head, v]);
  }
  if (Array.isArray(v)) return Buffer.concat([Buffer.from('('), ...v.map(encode), Buffer.from('t')]);
  if (v instanceof Map) return Buffer.concat([Buffer.from('}('), ...[...v].flatMap(([k,x]) => [encode(k), encode(x)]), Buffer.from('u')]);
  throw Error('Unsupported test fixture');
}

export function stream(value: unknown) {
  return Buffer.concat([Buffer.from([128, 2]), encode(value), Buffer.from('.')]);
}

export const arena = 2345678901234567891n;
export function report(schema = -1321852567, start: number | null = 100, accountId = 42, winner: number | null = 1) {
  const personal = Array(253).fill(null);
  Object.assign(personal, { 0: schema, 3: 15000, 19: 1200, 23: 130, 24: 10, 65: accountId, 66: 7,
    70: 1, 224: 3000, 225: [2000, 0], 226: [500, 0, 0] });
  const common = Array(21).fill(null);
  Object.assign(common, { 0: 70470436, 2: start, 3: winner, 6: 210, 7: 1 });
  const players = new Map(Array.from({ length: 30 }, (_, i) => [accountId + i, Array(7).fill(null)]));
  const teams = new Map(Array.from({ length: 30 }, (_, i) => [100 + i, []]));
  return stream([1, [arena, null, deflateSync(stream(new Map([[7, personal]]))),
    deflateSync(stream([common, players, teams, null]))]]);
}
