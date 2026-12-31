import type { CreditHistory } from '../../../shared/types/economy';

type Reading = CreditHistory['readings'][number];

export function balanceChanges(readings: Reading[], daily: boolean) {
  const rows: (Reading & { change: number; other: number })[] = [];
  let day: string | undefined;
  let previous = readings[0]?.credits;
  for (const sample of readings) {
    const key = new Date(sample.at).toDateString();
    const change = sample.credits - previous;
    previous = sample.credits;
    const row = rows.at(-1);
    if (row && day === key && (daily || (!change && !sample.battles))) {
      // Keep the time of each movement. Daily summaries use the last actual reading.
      if (daily) {
        row.at = sample.at;
        row.credits = sample.credits;
        row.change += change;
        row.battles += sample.battles;
        row.net += sample.net;
        row.other = row.change - row.net;
      }
    } else rows.push({ ...sample, change, other: change - sample.net });
    day = key;
  }
  return rows.reverse();
}
