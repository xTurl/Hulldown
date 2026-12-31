export const wgCommands = ['restore', 'connect', 'connectSaved', 'disconnect', 'sync', 'cancel'] as const;
export type WgCommand = typeof wgCommands[number];
export type WgRevocation = 'confirmed' | 'unconfirmed' | 'active';
export interface WgSnapshot {
  syncedAt: number;
  credits: number;
  gold: number | null;
  bonds: number | null;
  freeXp: number | null;
  isPremium: boolean | null;
  premiumUntil: number | null;
  garage: { id: number; name: string | null }[] | null;
  reserves: { id: number; count: number; state: 'ACTIVE' | 'INACTIVE' | 'USED'; expires: number | null; label: string | null; credits: boolean }[] | null;
}
export interface WgConnection {
  linked: boolean;
  expiresAt?: number;
  temporary?: boolean;
  issue?: 'unavailable' | 'failed' | 'expired' | 'wrongPlayer' | 'timeout' | 'blocked' | 'unauthorized' | 'storage' | 'removal';
  revocation?: WgRevocation;
  historyFailed?: boolean;
  snapshot?: WgSnapshot;
}
