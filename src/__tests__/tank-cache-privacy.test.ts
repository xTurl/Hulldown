import { describe, expect, it, vi } from 'vitest';
import { getTankDetails, saveTankDetails } from '../main/services/repos/api-cache-repo';

let data = '';
vi.mock('../main/services/db', () => ({
  getDb: () => ({
    prepare: () => ({
      run: (_id: number, stored: string) => { data = stored; },
      get: () => ({ data, updated_at: 123 }),
    }),
  }),
}));

describe('per-player tank cache', () => {
  it('rejects legacy, mismatched and cross-region entries without storing the config', () => {
    const player = { accountId: 100, region: 'EU', claudeApiKey: 'must-not-be-cached' };
    const tank = { name: 'Leopard 1', recommendations: { summary: 'Example' } };
    data = JSON.stringify(tank);
    expect(getTankDetails(1, player)).toBeNull();
    saveTankDetails(1, tank, player);
    expect(data).not.toContain(player.claudeApiKey);
    expect(getTankDetails(1, player)?.data).toEqual(tank);
    expect(getTankDetails(1, { ...player, accountId: 101 })).toBeNull();
    expect(getTankDetails(1, { ...player, region: 'NA' })).toBeNull();
  });
});
