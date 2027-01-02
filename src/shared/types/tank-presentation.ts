export interface VehicleModel {
  tankId: number;
  key: string;
  tier: number;
  type?: string;
}

export interface TankPresentation {
  vehicles: VehicleModel[];
  flags: Partial<Record<string, string>>;
  mastery: Partial<Record<number, string>>;
}
