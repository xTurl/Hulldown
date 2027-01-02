import type { BattleRecord } from './index';

/** One finding in the current selection. The first trainable finding is the recommended drill. */
export interface CoachInsight {
  family: 'opening' | 'shooting' | 'vehicle' | 'pace' | 'map' | 'class' | 'trend' | 'highlight';
  direction: 'up' | 'down' | 'steady' | 'observation';
  title: string;
  reason: string;
  detail: string;
  instruction: string;
  key: string;
  name: string;
  kind: 'opening' | 'damage' | 'assist' | 'accuracy' | 'penetration';
  /** Seconds for opening, percentage points for firing drills, damage otherwise. */
  target: number;
  canTrain: boolean;
  /** A small preview, with the full selection available by account-scoped row ID. */
  evidence: BattleRecord[];
  evidenceIds: number[];
  /** Chronological, after the tank, mode and measurement filters. */
  timeline?: { ids: number[]; total: number };
  targetBasis?: 'earlier' | 'median' | 'first-half';
}

export interface FormSignal {
  key: string;
  name: string;
  mode: string;
  kind: 'early' | 'penetration' | 'damage' | 'combined' | 'trades';
  recent: number;
  previous: number;
  ids: number[];
  earlier: number;
}
