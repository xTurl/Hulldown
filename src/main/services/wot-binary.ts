/**
 * Data-only subset of the Python protocol 2 stream used by the WoT client.
 * Keep strings binary (the cache contains compressed sections), integer IDs
 * lossless, and dictionaries as Maps. No globals, reducers or object hooks.
 */
export function requireData(condition: unknown): asserts condition {
  if (!condition) throw new Error('Unsupported or truncated WoT data');
}

export function readWotData(bytes: Buffer): unknown {
  requireData(bytes.length <= 2 * 1024 * 1024 && bytes[0] === 0x80 && bytes[1] === 2);
  let pos = 2;
  const stack: unknown[] = [];
  const memo = new Map<number, unknown>();
  const marks: number[] = [];
  function take(n: number) {
    requireData(pos + n <= bytes.length);
    pos += n;
    return bytes.subarray(pos - n, pos);
  }
  function size() { return take(4).readUInt32LE(); }
  function pop(n: number) {
    requireData(stack.length - n >= (marks.at(-1) ?? 0));
    return stack.splice(stack.length - n, n);
  }
  function marked() {
    const index = marks.pop();
    requireData(index !== undefined);
    return pop(stack.length - index);
  }
  for (let steps = 0; pos < bytes.length && steps < 150_000; steps++) {
    const op = bytes[pos++];
    switch (op) {
      case 0x4e: stack.push(null); break;
      case 0x88: case 0x89: stack.push(op === 0x88); break;
      case 0x4b: stack.push(take(1)[0]); break;
      case 0x4d: stack.push(take(2).readUInt16LE()); break;
      case 0x4a: stack.push(take(4).readInt32LE()); break;
      case 0x47: stack.push(take(8).readDoubleBE()); break;
      case 0x8a: { // LONG1, including unsigned 64-bit arena IDs
        const n = take(1)[0];
        requireData(n <= 9);
        const b = take(n);
        let value = 0n;
        for (let i = n - 1; i >= 0; i--) value = (value << 8n) | BigInt(b[i]);
        stack.push(BigInt.asIntN(8 * n, value));
        break;
      }
      case 0x55: stack.push(take(take(1)[0])); break;
      case 0x54: case 0x58: stack.push(take(size())); break;
      case 0x71: case 0x72:
        requireData(stack.length > 0);
        memo.set(op === 0x71 ? take(1)[0] : size(), stack.at(-1));
        break;
      case 0x68: case 0x6a: {
        const ref = op === 0x68 ? take(1)[0] : size();
        requireData(memo.has(ref));
        stack.push(memo.get(ref));
        break;
      }
      case 0x28: marks.push(stack.length); break;
      case 0x5d: stack.push([]); break;
      case 0x7d: stack.push(new Map()); break;
      case 0x74: stack.push(marked()); break;
      case 0x85: case 0x86: case 0x87: stack.push(pop(op - 0x84)); break;
      case 0x61: case 0x65: {
        const items = op === 0x61 ? pop(1) : marked();
        const list = stack.at(-1);
        requireData(Array.isArray(list));
        for (const item of items) list.push(item);
        break;
      }
      case 0x73: case 0x75: {
        const pairs = op === 0x73 ? pop(2) : marked();
        const dict = stack.at(-1);
        requireData(dict instanceof Map && pairs.length % 2 === 0);
        for (let i = 0; i < pairs.length; i += 2) dict.set(pairs[i], pairs[i + 1]);
        break;
      }
      case 0x2e:
        requireData(pos === bytes.length && !marks.length && stack.length === 1);
        return stack[0];
      default: throw new Error('Unsupported WoT opcode');
    }
  }
  throw new Error('Incomplete or oversized WoT stream');
}
