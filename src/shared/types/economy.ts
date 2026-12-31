import type { EconomyDay, SessionPeriod } from './index';

export interface EconomyQuery {
  period: Exclude<SessionPeriod, 'library'>;
  tier?: number;
  type?: string;
  premium?: boolean;
  tankKey?: string;
  tankId?: number;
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
  tankId?: number;
  key: string;
  name: string;
  type?: string;
  tier?: number;
  premium?: boolean;
}

export interface EconomyTank extends EconomyVehicle, EconomyFigures {
  reportGroups?: { key: string; battles: number }[];
  wn8: number | null;
  wnx: number | null;
  wnxRated: number;
  wnxFallback?: boolean;
  previousAmmo?: { total: number; battles: number };
}

export interface EconomyBand {
  start: number;
  battles: number;
  average: number;
}

export interface PremiumComparison {
  battles: number;
  applied: number;
  withBonus: number;
  withoutBonus: number;
}

export interface EconomyReport {
  premiumComparison?: PremiumComparison;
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

export const historyActions = ['read', 'enable', 'erase'] as const;
export type HistoryAction = typeof historyActions[number];
export interface CreditHistory {
  enabled: boolean;
  readings: { at: number; credits: number; net: number; battles: number }[];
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
}

export interface CreditVehicle {
  timed: number;
  timedNet: number;
  seconds: number;
  tankId: number | null;
  key: string;
  name: string;
  battles: number;
  net: number;
}

export interface CreditOverview {
  plan: CreditPlan | null;
  vehicles: CreditVehicle[];
  premiumBattleAt: number | null;
}
