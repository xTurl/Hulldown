import type { BattleRecord } from './index';

export interface Goal {
  key: string;
  name: string;
  kind: 'opening' | 'damage' | 'assist' | 'accuracy' | 'penetration';
  target: number;
  title: string;
  instruction: string;
  scenario?: string;
  /** Specific Random format of the observation. Legacy and lab drills cover all Random formats. */
  mode?: string;
}

export interface Reference {
  basis?: 'session' | 'recent';
  previous?: { finished: number; met: number; known: number };
  first: number;
  last: number;
  count: number;
  damage: number;
  assist: number;
  met: number;
  known: number;
}

export interface DrillRun {
  id: number;
  goal: Goal;
  since: number;
  reference: Reference | null;
  battles: BattleRecord[];
  finished: number | null;
  /** One-time notice for a late fifth report from an earlier session. */
  archived?: true;
}

interface DrillConfirmation {
  id: number;
  attempts: number;
}

export type DrillAction =
  | { type: 'status'; legacy?: Goal & { since: number } }
  | { type: 'start'; goal: Goal; reference: Reference | null; confirmed?: DrillConfirmation }
  | { type: 'clear'; confirmed: DrillConfirmation };
