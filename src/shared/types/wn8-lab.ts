import type { COACH_PERIODS } from '../utils/periods';
import type { RatingGroup } from '../utils/wn8';

export type Wn8Period = typeof COACH_PERIODS[number];

export interface Wn8TankSample extends RatingGroup {
  key: string;
  name: string;
  /** All Random Battle starts. Only complete reports contribute to totals. */
  total: number;
}

export interface Wn8LabData {
  /** Time the XVM table was downloaded. Null on fresh offline installs. */
  updatedAt: number | null;
  wnxUpdatedAt?: number;
  tanks: Wn8TankSample[];
}
