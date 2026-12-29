import type { z } from 'zod';

// Keep valid records in a mixed response. A missing list is different from an empty one.
export function parseRows<T>(data: unknown, schema: z.ZodType<T>) {
  if (!Array.isArray(data)) return null;
  const rows: T[] = [];
  let missing = 0, invalid = 0;
  for (const row of data) {
    if (row == null) { missing++; continue; }
    const parsed = schema.safeParse(row);
    if (parsed.success) rows.push(parsed.data);
    else invalid++;
  }
  return { rows, missing, invalid, total: data.length };
}

// Ratings share one revision date. A damaged update must not erase known vehicles
// or silently combine values from two revisions.
export function losesCoverage(previous: ReadonlyMap<number, unknown>, next: ReadonlyMap<number, unknown>) {
  for (const id of previous.keys()) if (!next.has(id)) return true;
  return false;
}
