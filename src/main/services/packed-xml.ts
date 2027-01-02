// BigWorld packed XML. The names table is shared by all nested sections.
export function packedRoot(xml: Buffer) {
  if (xml.readUInt32LE() !== 0x62a14e45) throw Error('Unknown arena format');
  const last = xml.indexOf(Buffer.from([0, 0]), 5);
  if (last < 6 || last > 65536) throw Error('Missing field names');
  return { names: xml.toString('utf8', 5, last).split('\0'), section: xml.subarray(last + 2) };
}

export function* packedFields(names: string[], section: Buffer) {
  const count = section.readUInt16LE(), base = 6 + count * 6;
  let start = section.readUInt32LE(2) & 0x0fffffff;
  if (base + start > section.length) throw Error('Bad field length');
  for (let i = 6; i < base; i += 6) {
    const entry = section.readUInt32LE(i + 2), end = entry & 0x0fffffff;
    if (base + end > section.length || end < start) throw Error('Bad field length');
    yield { name: names[section.readUInt16LE(i)], kind: entry >>> 28, section: section.subarray(base + start, base + end) };
    start = end;
  }
}

export function packedValue(xml: Buffer, ...keys: string[]) {
  const { names, section } = packedRoot(xml);
  let current = { kind: 0, section };
  for (const key of keys) {
    if (current.kind) throw Error('Missing nested field');
    const field = packedFields(names, current.section).find(item => item.name === key);
    if (!field) throw Error('Unknown field');
    current = field;
  }
  return current;
}
