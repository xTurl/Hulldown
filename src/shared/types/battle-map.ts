/** Normalised coordinates from the top left. Angles run clockwise from north. */
export interface MapPoint { x: number; y: number }
export interface TimedPoint extends MapPoint { time: number }
export interface VehiclePoint extends TimedPoint {
  /** Approximate gun azimuth at this observation, in degrees clockwise from north. */
  gunBearing?: number;
  /** Exclusive end of a minimap position, which updates only on change. */
  minimapUntil?: number;
  /** Player position checked for possible direct fire at this enemy observation. */
  crossfireAt?: MapPoint;
}
export interface VehicleHealth {
  max: number;
  /** Absolute readings, never interpolated. Null ends a sighting. */
  readings: { time: number; hp: number | null }[];
}
export interface VehicleContact {
  slot?: number;
  /** Only final vehicle results supply the compact descriptor. */
  tankId?: number;
  name: string;
  tankType?: string;
  destroyedAt?: number;
  /** Stops the last-known marker without claiming a confirmed team loss. */
  inactiveAt?: number;
  health?: VehicleHealth;
  platoon?: boolean;
  /** Sparse vehicle observations only. Gaps are not a route. */
  samples: VehiclePoint[];
}
export interface IncomingHit extends TimedPoint {
  slot?: number;
  lost: number;
  /** Position in the recording's HP loss list, including non-direct losses. */
  lossIndex?: number;
  tankId?: number;
  name?: string;
  /** Observed tank position at launch. Never a last-known or extrapolated position. */
  from?: MapPoint;
  /** A point inside a nearby static rock model, not a proposed driving destination. */
  rock?: MapPoint;
}
export interface FiringPosition extends TimedPoint {
  bearing: number;
  /** Ground rise relative to the tank in metres. Null if no candidate was found. */
  ridge?: { distance: number; height: number } | null;
  /** HP lost on the firing tick, separate from the following interval. */
  lostAtFire?: number;
  /** Damage after firing, up to 4 seconds, ending at the next shot. */
  lost?: number;
  /** Seconds to the first loss, even when a burst continues. */
  firstLossDelay?: number;
  /** Seconds to the last recorded loss in that interval. */
  lossDelay?: number;
  /** Farthest distance up to that loss, or over the interval without a loss. */
  moved?: number;
}

// Ordinal in the validated enemy roster, unrelated to accounts and game entity IDs.
export interface RecordedTank { name: string; tankId?: number; slot?: number }
export type ShellType = 'AP' | 'APCR' | 'HEAT' | 'HE';
export type ShotOutcome = 'ground' | 'obstacle' | 'stone' | 'water' | 'miss';
export type ShotEffect = 'ricochet' | 'deflected' | 'deflectedBlocked' | 'blocked' | 'critical' | 'unconfirmed'
  | 'trackHit' | 'trackDamaged' | 'wheelHit' | 'wheelDamaged' | 'chassisHit' | 'chassisDamaged'
  | 'gunHit' | 'gunDamaged' | 'moduleHit' | 'moduleDamaged';
export interface ShotTarget extends RecordedTank { dealt: number; effects?: ShotEffect[] }
export interface RecordedZeroHit { time: number; attacker: RecordedTank; effects?: ShotEffect[]; ammo?: ShellType }

/** Own recorded events only. A missing target is not a confirmed miss. */
export interface RecordingEvents {
  duels?: (RecordedTank & { dealt: number; taken: number; hits: number; pens: number; incoming: number })[];
  shots: { time: number; target?: ShotTarget; ammo?: ShellType; outcome?: ShotOutcome }[];
  losses: { time: number; lost: number; attacker?: RecordedTank; ammo?: ShellType }[];
  /** Confirmed enemy impacts without HP loss. Keep loss indices and coaching independent. */
  zeroHits?: RecordedZeroHit[];
  /** WoT counts individual hits, even when a burst has fewer timed events. */
  incomingReport?: { zeroHits: number; ricochets: number };
}

export interface BattleMap {
  status: 'ready';
  playerModel?: string;
  /** One-block recording, with or without a matched garage report. */
  partial?: boolean;
  /** Playback without a verified result. No coaching or scoring. */
  recordingOnly?: boolean;
  events?: RecordingEvents;
  size: number;
  background?: Uint8Array;
  /** Optional terrain detail for magnified views. The overview keeps the game's minimap. */
  zoomBackground?: Uint8Array;
  route: VehiclePoint[][];
  health?: VehicleHealth;
  /** Standard battle bases on a matching map build. Never vehicle positions. */
  bases?: [MapPoint, MapPoint];
  contacts?: VehicleContact[];
  /** Includes missing tracks, so a gap cannot be counted as a destroyed teammate. */
  allies?: VehicleContact[];
  incoming: IncomingHit[];
  shots: FiringPosition[];
  shotsVerified: boolean;
  olderMap: boolean;
}
export type BattleMapResult = BattleMap | { status: 'events'; events: RecordingEvents }
  | { status: 'missing' | 'unsupported' | 'map-missing' | 'unavailable' };

export type BattleIcons = Partial<Record<ShellType | 'contour' | 'ricochet' | 'blocked' | 'critical' |
  'trackDamaged' | 'markOfMastery1' | 'markOfMastery2' | 'markOfMastery3' | 'markOfMastery4', string>>;

export interface MapVisit {
  id: number;
  playedAt: number;
  type: string;
  tank: string;
  mode: string;
  result: 'win' | 'loss' | 'draw';
  side: 1 | 2;
  older: boolean;
  start: MapPoint;
  route: MapPoint[][];
  opening?: TimedPoint;
  loss?: TimedPoint & { lost: number };
  support?: TimedPoint;
  shots: (TimedPoint & { dealt: number })[];
}

export interface MapHistory {
  checked: number;
  visits: MapVisit[];
  background?: Uint8Array;
}
