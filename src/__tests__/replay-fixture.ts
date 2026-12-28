function uint32(n: number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(n);
  return bytes;
}

// Allow pre-encoded JSON for numeric arena IDs beyond Number.MAX_SAFE_INTEGER.
export function buildReplayBuffer(setup: object, result?: object, magic = 0): Buffer {
  const blocks = result === undefined ? [setup] : [setup, result];
  const data = blocks.flatMap(block => {
    const bytes = Buffer.isBuffer(block) ? block : Buffer.from(JSON.stringify(block));
    return [uint32(bytes.length), bytes];
  });
  return Buffer.concat([uint32(magic), uint32(blocks.length), ...data]);
}

export const BLOCK0_NORMAL = {
  dateTime: '03.04.2026 12:16:09',
  playerVehicle: 'germany-G123_E100',
  mapDisplayName: 'Prokhorovka',
  gameplayID: 'ctf',
  playerID: 112233,
  playerName: 'SnipeKing',
  serverName: 'EU1',
};

export const BLOCK1_WIN = {
  arenaUniqueID: '9999',
  common: { winnerTeam: 1, duration: 600 },
  personal: {
    '112233': {
      team: 1, damageDealt: 3500, damageAssistedRadio: 400, damageAssistedTrack: 100,
      kills: 2, shots: 10, directEnemyHits: 8, piercings: 7, spotted: 1,
      xp: 900, credits: 40000, health: 200, droppedCapturePoints: 0,
      damageReceived: 500, damageBlockedByArmor: 300, autoRepairCost: 2000,
      autoLoadCost: [3000, 0], autoEquipCost: [500, 0, 0],
      markOfMastery: 3, marksOnGun: 1, lifeTime: 580, achievements: [],
    },
  },
};

export function makeReplay(playerID: number | undefined, arenaId = '1234'): Buffer {
  const block0 = {
    ...BLOCK0_NORMAL,
    playerID,
  };
  const block1 = {
    arenaUniqueID: arenaId,
    common: { winnerTeam: 1, duration: 600 },
    personal: {
      [String(playerID ?? 'x')]: {
        team: 1, damageDealt: 1000, damageAssistedRadio: 0, damageAssistedTrack: 0,
        kills: 0, shots: 0, directEnemyHits: 0, piercings: 0, spotted: 0,
        xp: 0, credits: 0, health: 100, droppedCapturePoints: 0,
        damageReceived: 0, damageBlockedByArmor: 0, autoRepairCost: 0,
        markOfMastery: 0, marksOnGun: 0, lifeTime: 0, achievements: [],
      },
    },
  };
  return buildReplayBuffer(block0, block1);
}
