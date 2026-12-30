/** Normalised coordinates from the top left. Angles run clockwise from north. */
export interface MapPoint { x: number; y: number }
export interface TimedPoint extends MapPoint { time: number }
export interface VehiclePoint extends TimedPoint {
  /** Approximate gun azimuth at this observation, in degrees clockwise from north. */
  gunBearing?: number;
}
export interface VehicleHealth {
  max: number;
  /** Absolute readings, never interpolated. Null ends a sighting. */
  readings: { time: number; hp: number | null }[];
}
export interface VehicleContact {
  /** Only final vehicle results supply the compact descriptor. */
  tankId?: number;
  name: string;
  tankType?: string;
  destroyedAt?: number;
  health?: VehicleHealth;
  platoon?: boolean;
  /** Sparse vehicle observations only. Gaps are not a route. */
  samples: VehiclePoint[];
}
export interface IncomingHit extends TimedPoint {
  lost: number;
  tankId: number;
  name: string;
  /** Observed tank position at launch. Never a last-known or extrapolated position. */
  from?: MapPoint;
  /** A point inside a nearby static rock model, not a proposed driving destination. */
  rock?: MapPoint;
}
export interface FiringPosition extends TimedPoint {
  bearing: number;
  /** Ground rise relative to the tank in metres. Null if no candidate was found. */
  ridge?: { distance: number; height: number } | null;
  /** Damage after firing, up to 4 seconds, ending at the next shot. */
  lost?: number;
  /** Seconds to the last recorded loss in that interval. */
  lossDelay?: number;
  /** Farthest distance up to that loss, or over the interval without a loss. */
  moved?: number;
}

export interface BattleMap {
  status: 'ready';
  /** One-block recording paired with an individual garage result. */
  partial?: boolean;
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
export type BattleMapResult = BattleMap | { status: 'missing' | 'unsupported' | 'map-missing' | 'unavailable' };
