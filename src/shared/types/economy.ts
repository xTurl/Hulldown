import type { EconomyDay, SessionPeriod } from './index';

export interface EconomyQuery {
  period: Exclude<SessionPeriod, 'library'>;
  tier?: number;
  type?: string;
  premium?: boolean;
  tankKey?: string;
}

export interface EconomyFigures {
  battles: number;
  gross: number;
  repairs: number;
  ammo: number;
  consumables: number;
  unsplit: number;
  detailed: number;
  net: number;
  average: number;
  median: number;
  hourly: number | null;
  timed: number;
  profitable: number;
  best: number;
  worst: number;
  perShot: number | null;
  perDamage: number | null;
  winNet: number | null;
  lossNet: number | null;
  winRate: number;
  damage: number;
}

export interface EconomyVehicle {
  key: string;
  name: string;
  type?: string;
  tier?: number;
  premium?: boolean;
}

export interface EconomyTank extends EconomyVehicle, EconomyFigures {
  wn8: number | null;
  wnx: number | null;
  wnxRated: number;
  wnxFallback?: boolean;
  previousAmmo?: number;
}

export interface EconomyBand {
  start: number;
  battles: number;
  average: number;
}

export interface EconomyReport {
  vehicles: EconomyVehicle[];
  totals: EconomyFigures | null;
  previous: EconomyFigures | null;
  tanks: EconomyTank[];
  days: (EconomyDay & { tankKeys?: string[] })[];
  timeline?: { at: number; grossCredits: number; netCredits: number }[];
  tiers: EconomyBand[];
  damage: EconomyBand[];
  distribution: EconomyBand[];
}

export interface CreditGoal {
  id: number;
  name: string;
  target: number;
}

export type CreditAction =
  | { type: 'status' }
  | { type: 'add'; name: string; target: number; balance?: number | null; monitor: boolean }
  | { type: 'edit'; id: number; name: string; target: number }
  | { type: 'balance'; balance: number }
  | { type: 'monitor'; id: number | null }
  | { type: 'remove'; id: number };

export interface CreditPlan {
  goals: CreditGoal[];
  monitor: number | null;
  since: number;
  opening: number;
  net: number;
  battles: number;
  balance: number;
  earners: { name: string; battles: number; net: number }[];
}
