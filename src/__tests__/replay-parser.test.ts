import { BLOCK0_NORMAL, BLOCK1_WIN, buildReplayBuffer, makeReplay } from './replay-fixture';
import { formatTankName } from '../shared/utils/vehicles';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// fs mock — must be hoisted before importing the module under test
// ---------------------------------------------------------------------------

 
const mockReaddirSync  = vi.fn<(...args: any[]) => string[]>();
const mockReaddirAsync = vi.fn<(...args: any[]) => Promise<string[]>>();
const mockOpenSync     = vi.fn<(...args: any[]) => number>();
const mockReadSync     = vi.fn<(...args: any[]) => number>();
const mockCloseSync    = vi.fn<(...args: any[]) => void>();
 

vi.mock('fs', () => ({
  default: {
    statSync: () => ({ mtimeMs: 1, ctimeMs: 1 }),
    readdirSync: (...args: unknown[]) => mockReaddirSync(...(args as [])),
    openSync:    (...args: unknown[]) => mockOpenSync(...(args as [])),
    readSync:    (...args: unknown[]) => mockReadSync(...(args as [])),
    closeSync:   (...args: unknown[]) => mockCloseSync(...(args as [])),
    promises: {
      readdir: (...args: unknown[]) => mockReaddirAsync(...(args as [])),
    },
  },
}));

// Import AFTER mocks are set up
import {
  parseReplay,
  scanReplays,
  detectAllPlayersFromReplays,
  detectPlayerFromReplays,
  inspectReplayFolder,
} from '../main/services/replay-parser';

/**
 * Set up fs mocks so that reading the replay file returns `replayBuf`.
 * The implementation mimics `fs.readSync(fd, buf, offset, length, position)`.
 */
function setupReplayFile(replayBuf: Buffer): void {
  mockOpenSync.mockReturnValue(3); // fake fd
  mockReadSync.mockImplementation(
    (_fd: number, buf: Buffer, bufOffset: number, length: number, position: number) => {
      const slice = replayBuf.slice(position, position + length);
      slice.copy(buf, bufOffset);
      return slice.length;
    },
  );
  mockCloseSync.mockReturnValue(undefined);
}

// ---------------------------------------------------------------------------
// parseReplay — playerAccountId
// ---------------------------------------------------------------------------

describe('Frontline vehicle totals', () => {
  const first = { ...BLOCK1_WIN.personal['112233'], accountDBID: 112233, typeCompDescr: 9, health: 0, lifeTime: 175 };
  const second = { ...first, typeCompDescr: 5, damageDealt: 1250, health: 1, lifeTime: 225 };
  function parse(other: object | null) {
    setupReplayFile(buildReplayBuffer({ ...BLOCK0_NORMAL, gameplayID: 'epic', battleType: 27 }, [{
      ...BLOCK1_WIN, common: { ...BLOCK1_WIN.common, bonusType: 27 },
      personal: { 9: first, avatar: { credits: 80000, xp: 1800 }, 5: other },
    }]));
    return parseReplay('/fake/frontline.wotreplay');
  }
  it('sums all vehicles once regardless of numeric key order, without counting avatar rewards', () => {
    const b = parse(second);
    expect(b).toMatchObject({
      tankName: 'Multiple vehicles', vehicleCount: 2, battleType: 'Frontline', bonusType: 27, result: 'win',
      damage: 4750, kills: 4, assist: 1000, shots: 20, hits: 16, pens: 14, lifeTime: 400,
      survived: true, xp: 1800, credits: 80000, netCredits: 69000, repairCost: 4000, markOfMastery: 0,
    });
    expect(b?.tankId).toBeUndefined();
  });
  it('rejects mixed teams, conflicting owners and broken counters in a secondary vehicle', () => {
    expect(parse(null)).toMatchObject({ result: 'incomplete', damage: 0, playerAccountId: 112233 });
    expect(parse({ ...second, team: null })?.result).toBe('incomplete');
    expect(parse({ ...second, accountDBID: 88 })?.playerAccountId).toBeUndefined();
    expect(parse({ ...second, team: 2 })).toBeNull();
    expect(parse({ ...second, credits: [5, 7] })).toBeNull();
    expect(parse({ ...second, damageDealt: undefined })?.result).toBe('incomplete');
  });
});

it('distinguishes an invalid setup from a recoverable null result or vehicle', () => {
  const issue = vi.fn();
  setupReplayFile(buildReplayBuffer(Buffer.from('null'), BLOCK1_WIN));
  expect(parseReplay('game.wotreplay', issue)).toBeNull();
  expect(issue).toHaveBeenCalledWith('format');
  for (const result of [Buffer.from('null'), [null], { ...BLOCK1_WIN, common: null },
    { ...BLOCK1_WIN, personal: null }, { ...BLOCK1_WIN, personal: { tank: null } }]) {
    setupReplayFile(buildReplayBuffer({ ...BLOCK0_NORMAL, battleType: 1 }, result));
    const game = parseReplay('game.wotreplay', issue);
    expect(game).toMatchObject({ result: 'incomplete', playerAccountId: 112233, bonusType: 1 });
    expect(issue).toHaveBeenLastCalledWith('incomplete');
    if ('arenaUniqueID' in result) expect(game?.resultArenaId).toBe('9999');
  }
});

describe('parseReplay — playerAccountId', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([[27, 1], [1, 'other']])('rejects contradictory Random mode markers %s and %s', (battleType, bonusType) => {
    setupReplayFile(buildReplayBuffer({ ...BLOCK0_NORMAL, battleType }, {
      ...BLOCK1_WIN, common: { ...BLOCK1_WIN.common, bonusType },
    }));
    expect(parseReplay('/fake/conflict.wotreplay')).toBeNull();
  });

  it('should return playerAccountId from block0.playerID for a normal battle (numBlocks >= 2)', () => {
    const buf = buildReplayBuffer(BLOCK0_NORMAL, BLOCK1_WIN);
    setupReplayFile(buf);

    const result = parseReplay('/fake/replay.wotreplay');

    expect(result).not.toBeNull();
    expect(result?.playerAccountId).toBe(112233);
  });

  it.each([undefined, 0, 650])('preserves stun assistance %s separately from tracking and spotting', damageAssistedStun => {
    const personal = { ...BLOCK1_WIN.personal['112233'], typeCompDescr: 8705, damageAssistedStun };
    setupReplayFile(buildReplayBuffer(BLOCK0_NORMAL, { ...BLOCK1_WIN, personal: { 112233: personal } }));
    const result = parseReplay('/fake/stun.wotreplay');
    expect(result?.assist).toBe(personal.damageAssistedRadio + personal.damageAssistedTrack);
    expect(result?.stunAssist).toBe(damageAssistedStun);
  });

  it('should return playerAccountId from block0.playerID for an abandoned battle (numBlocks === 1)', () => {
    const block0 = {
      ...BLOCK0_NORMAL,
      playerID: 554433,
    };
    const buf = buildReplayBuffer(block0);
    setupReplayFile(buf);

    const result = parseReplay('/fake/replay.wotreplay');

    expect(result).not.toBeNull();
    expect(result?.playerAccountId).toBe(554433);
  });

  it('accepts a zero header ID only with a valid personal account ID', () => {
    const header = { ...BLOCK0_NORMAL, playerID: 0 };
    const result = { ...BLOCK1_WIN, personal: { tank: { ...BLOCK1_WIN.personal['112233'], accountDBID: 112233 } } };
    setupReplayFile(buildReplayBuffer(header, [result]));
    expect(parseReplay('/fake/resumed.wotreplay')).toMatchObject({ playerAccountId: 112233, result: 'win' });
    for (const data of [buildReplayBuffer(header), buildReplayBuffer(header, BLOCK1_WIN),
      buildReplayBuffer({ ...header, playerID: -1 }, result), buildReplayBuffer({ ...header, playerID: 77 }, result)]) {
      setupReplayFile(data);
      expect(parseReplay('/fake/other.wotreplay')?.playerAccountId).toBeUndefined();
    }
  });

  it('should return playerAccountId as undefined when block0 has no playerID', () => {
    const block0WithoutId = {
      dateTime:       '03.04.2026 12:16:09',
      playerVehicle:  'germany-G123_E100',
      mapDisplayName: 'Prokhorovka',
      gameplayID:     'ctf',
      playerName:     'SnipeKing',
      serverName:     'EU1',
      // no playerID
    };
    const block1 = {
      ...BLOCK1_WIN,
      personal: {
        undefined: BLOCK1_WIN.personal['112233'],
      },
    };
    const buf = buildReplayBuffer(block0WithoutId, block1);
    setupReplayFile(buf);

    const result = parseReplay('/fake/replay.wotreplay');

    expect(result).not.toBeNull();
    expect(result?.playerAccountId).toBeUndefined();
  });

  it('should return null for empty file (numBlocks === 0)', () => {
    const emptyHeader = Buffer.alloc(8); // numBlocks = 0
    setupReplayFile(emptyHeader);

    const result = parseReplay('/fake/empty.wotreplay');

    expect(result).toBeNull();
  });

  it('should return null for abandoned battle missing required fields', () => {
    const block0 = { playerID: 111, playerVehicle: 'germany-G123_E100' }; // no dateTime
    const buf = buildReplayBuffer(block0);
    setupReplayFile(buf);

    const result = parseReplay('/fake/broken.wotreplay');

    expect(result).toBeNull();
  });

  it.each(['31.02.2026 11:15:00', '31.04.2026 12:20:00', '02.04.2026 24:00:00', '03.04.2026 12:30:60'])(
    'rejects calendar rollover in %s', dateTime => {
      setupReplayFile(buildReplayBuffer({ ...BLOCK0_NORMAL, dateTime }, BLOCK1_WIN));
      expect(parseReplay('/fake/date.wotreplay')).toBeNull();
    },
  );

  it('rejects invalid winning team numbers', () => {
    setupReplayFile(buildReplayBuffer(BLOCK0_NORMAL, { ...BLOCK1_WIN, common: { winnerTeam: 99 } }));
    expect(parseReplay('/fake/winner.wotreplay')).toBeNull();
  });

  it.each(['xp', 'credits', 'damageReceived', 'damageBlockedByArmor', 'autoRepairCost', 'markOfMastery', 'marksOnGun'])(
    'rejects malformed %s before the SQLite batch', field => {
      const personal = { ...BLOCK1_WIN.personal['112233'], [field]: [5, 7] };
      setupReplayFile(buildReplayBuffer(BLOCK0_NORMAL, { ...BLOCK1_WIN, personal: { tank: personal } }));
      expect(parseReplay('/fake/stats.wotreplay')).toBeNull();
    },
  );

  it('should include correct result field for win in normal battle', () => {
    const buf = buildReplayBuffer(BLOCK0_NORMAL, BLOCK1_WIN);
    setupReplayFile(buf);

    const result = parseReplay('/fake/replay.wotreplay');

    expect(result?.result).toBe('win');
  });

  it('should set result to incomplete for abandoned battle', () => {
    const buf = buildReplayBuffer(BLOCK0_NORMAL);
    setupReplayFile(buf);

    const result = parseReplay('/fake/abandoned.wotreplay');

    expect(result?.result).toBe('incomplete');
  });

  it('identifies a pending setup across copies without conflating players, regions or battle formats', () => {
    function identity(change = {}, file = '1') {
      setupReplayFile(buildReplayBuffer({ ...BLOCK0_NORMAL, battleType: 1, ...change }));
      return parseReplay('/fake/' + file + '.wotreplay')!.arenaId;
    }
    const original = identity();
    expect(identity({ serverName: 'EU2' }, 'copy')).toBe(original);
    for (const change of [{ playerID: 222 }, { serverName: 'NA1' }, { mapDisplayName: 'Mines' },
      { playerVehicle: 'test:A' }, { gameplayID: 'encounter' }, { battleType: 27 },
      { dateTime: '03.04.2026 12:16:10' }]) {
      expect(identity(change)).not.toBe(original);
    }
  });

  it.each(['health', 'damageDealt', 'damageAssistedTrack', 'directEnemyHits', 'piercings', 'shots'])(
    'retains the setup but withholds a report missing %s', field => {
      const personal = { ...BLOCK1_WIN.personal['112233'], lifeTime: 80, [field]: undefined };
      setupReplayFile(buildReplayBuffer({ ...BLOCK0_NORMAL, battleType: 1 }, { ...BLOCK1_WIN, personal: { tank: personal } }));
      expect(parseReplay('/fake/result.wotreplay')).toMatchObject({
        arenaId: expect.stringMatching(/^partial_v2:[0-9a-f]{64}$/),
        result: 'incomplete', lifeTime: 0, bonusType: 1, playerAccountId: 112233,
      });
    },
  );

  it('reads totals, not a timeline, and stops exactly at the end of the second JSON block', () => {
    const data = buildReplayBuffer(BLOCK0_NORMAL, {
      ...BLOCK1_WIN, common: { winnerTeam: 2, duration: 341 },
      personal: { tank: {
        ...BLOCK1_WIN.personal['112233'], lifeTime: 108, health: 0, shots: 15, directEnemyHits: 13, piercings: 12,
        damageDealt: 2135, damageReceived: 1400, damageBlockedByArmor: 790,
        damageAssistedRadio: 400, damageAssistedTrack: 199, damageAssistedStun: 625, spotted: 2,
      } },
    });
    setupReplayFile(data);
    const bare = parseReplay('/fake/test.wotreplay');
    expect(bare).toMatchObject({
      result: 'loss', lifeTime: 108, survived: false, duration: 341, shots: 15, hits: 13, pens: 12,
      damage: 2135, damageReceived: 1400, damageBlocked: 790, assist: 599, stunAssist: 625, spotted: 2,
    });
    setupReplayFile(Buffer.concat([data, Buffer.from('{"firstShot":17,"position":[5,8]}')]));
    expect(parseReplay('/fake/test.wotreplay')).toEqual(bare);
    const [, , , length, position] = mockReadSync.mock.lastCall!;
    expect(position + length).toBe(data.length);
  });

  it('should calculate netCredits by subtracting repair, ammo and consumable costs', () => {
    const buf = buildReplayBuffer(BLOCK0_NORMAL, BLOCK1_WIN);
    setupReplayFile(buf);

    const result = parseReplay('/fake/replay.wotreplay');

    // credits(40000) - autoRepairCost(2000) - autoLoadCost(3000) - autoEquipCost(500) = 34500
    expect(result).toMatchObject({ credits: 40000, ammoCost: 3000, consumableCost: 500 });
    expect(result?.netCredits).toBe(34500);
  });

  it('should calculate netCredits when cost fields are arrays (real WoT replay format)', () => {
    const block1 = {
      arenaUniqueID: '7777',
      common: { winnerTeam: 1, duration: 400 },
      personal: {
        '112233': {
          team: 1, damageDealt: 2000, damageAssistedRadio: 0, damageAssistedTrack: 0,
          kills: 1, shots: 5, directEnemyHits: 4, piercings: 4, spotted: 0,
          xp: 600, credits: 30000, health: 150, droppedCapturePoints: 0,
          damageReceived: 0, damageBlockedByArmor: 0, autoRepairCost: 1500,
          autoLoadCost: [2500, 0], autoEquipCost: [400, 200, 0],
          markOfMastery: 2, marksOnGun: 0, lifeTime: 390, achievements: [],
        },
      },
    };
    const buf = buildReplayBuffer(BLOCK0_NORMAL, block1);
    setupReplayFile(buf);

    const result = parseReplay('/fake/replay3.wotreplay');

    // credits(30000) - repair(1500) - ammo([2500,0]=2500) - consumables([400,200,0]=600) = 25400
    expect(result?.netCredits).toBe(25400);
  });

  it('should calculate netCredits correctly when optional cost fields are absent', () => {
    const block1 = {
      arenaUniqueID: '8888',
      common: { winnerTeam: 1, duration: 300 },
      personal: {
        '112233': {
          team: 1, damageDealt: 1000, damageAssistedRadio: 0, damageAssistedTrack: 0,
          kills: 0, shots: 5, directEnemyHits: 3, piercings: 3, spotted: 0,
          xp: 400, credits: 20000, health: 300, droppedCapturePoints: 0,
          damageReceived: 0, damageBlockedByArmor: 0, autoRepairCost: 1000,
          // no autoLoadCost, no autoEquipCost
          markOfMastery: 1, marksOnGun: 0, lifeTime: 290, achievements: [],
        },
      },
    };
    const buf = buildReplayBuffer(BLOCK0_NORMAL, block1);
    setupReplayFile(buf);

    const result = parseReplay('/fake/replay2.wotreplay');

    // credits(20000) - autoRepairCost(1000) - 0 - 0 = 19000
    expect(result?.netCredits).toBe(19000);
  });
});

// ---------------------------------------------------------------------------
// scanReplays — player filtering
// ---------------------------------------------------------------------------

describe('scanReplays — player filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /**
   * Simulate a directory with `replays` list. Each entry is [filename, buffer].
   */
  function setupDir(entries: Array<{ name: string; buf: Buffer }>): void {
    const names = entries.map(e => e.name);
    mockReaddirSync.mockReturnValue(names);
    mockReaddirAsync.mockResolvedValue(names);

    mockOpenSync.mockImplementation((_path: string) => {
      // Return a fake fd — we use path to look up buffer below
      return 3;
    });

    // We need path lookup per open call
    let callIdx = 0;
    const allBufs = entries.map(e => e.buf);

    mockOpenSync.mockImplementation(() => callIdx++ < 0 ? 3 : 3); // always 3
    // Track which file index we're on based on openSync call count
    let fileIdx = 0;
    mockOpenSync.mockImplementation(() => {
      return fileIdx++; // use fileIdx as fd to look up buffer
    });

    mockReadSync.mockImplementation(
      (fd: number, buf: Buffer, bufOffset: number, length: number, position: number) => {
        const src = allBufs[fd];
        if (!src) return 0;
        const slice = src.slice(position, position + length);
        slice.copy(buf, bufOffset);
        return slice.length;
      },
    );

    mockCloseSync.mockReturnValue(undefined);
    fileIdx = 0; // reset so openSync resets too
    mockOpenSync.mockImplementation(() => {
      // capture fileIdx in closure — each call increments
      const idx = fileIdx;
      fileIdx++;
      return idx;
    });
  }

  it('isolates bad files, includes filenames and imports both valid neighbours', async () => {
    setupDir([
      { name: 'a.wotreplay', buf: makeReplay(1, '1') },
      { name: 'b.wotreplay', buf: buildReplayBuffer({ ...BLOCK0_NORMAL, playerID: 1 }, {
        ...BLOCK1_WIN, personal: { tank: { ...BLOCK1_WIN.personal['112233'], xp: [5, 7] } },
      }) },
      { name: 'c.wotreplay', buf: makeReplay(1, '3') },
    ]);
    const batch = vi.fn();
    const result = await scanReplays('/batch', 1, new Set(), batch);
    expect(result).toMatchObject({ added: 2, errors: 1, errorFiles: ['b.wotreplay'] });
    expect(batch.mock.calls[0][0].map((row: any) => row.arenaId)).toEqual(['1', '3']);
  });

  it('keeps verified foreign regions out of a scan even for the same numeric owner', async () => {
    setupDir([{ name: 'a.wotreplay', buf: makeReplay(1) }]);
    expect(await scanReplays('/regions', 1, new Set(), () => {}, undefined, 'NA')).toMatchObject({ added: 0, skipped: 1 });
  });

  it('returns control during a scan with only rejected files', async () => {
    const entries = Array.from({ length: 201 }, (_, i) => ({ name: i + '.wotreplay', buf: makeReplay(2) }));
    setupDir(entries);
    let at = 0;
    setImmediate(() => { at = mockOpenSync.mock.calls.length; });
    await scanReplays('/foreign', 1, new Set(), () => {});
    expect(at).toBe(100);
  });

  it('should add replay when playerAccountId matches accountId', async () => {
    const MY_ID = 112233;
    const buf = makeReplay(MY_ID, 'arena-1');
    setupDir([{ name: '2026-01-01_battle.wotreplay', buf }]);

    const batches: unknown[] = [];
    const result = await scanReplays('/replays', MY_ID, new Set(), b => batches.push(b));

    expect(result.added).toBe(1);
    expect(result.skipped).toBe(0);
    expect(batches.length).toBe(1);
  });

  it('should skip replay when playerAccountId does not match accountId', async () => {
    const MY_ID    = 112233;
    const OTHER_ID = 999999;
    const buf = makeReplay(OTHER_ID, 'arena-other');
    setupDir([{ name: '2026-01-01_other.wotreplay', buf }]);

    const batches: unknown[] = [];
    const result = await scanReplays('/replays', MY_ID, new Set(), b => batches.push(b));

    expect(result.added).toBe(0);
    expect(result.skipped).toBe(1);
    expect(batches.length).toBe(0);
  });

  it('never assigns unverified files to the active player in a shared replay folder', async () => {
    const header = { ...BLOCK0_NORMAL, playerID: undefined };
    const partial = buildReplayBuffer(header);
    const files = [
      { name: 'old.wotreplay', buf: makeReplay(undefined, 'arena-old') },
      { name: 'partial.wotreplay', buf: partial },
    ];
    for (const id of [112233, 445566]) {
      setupDir(files);
      const batch = vi.fn();
      const result = await scanReplays('/replays', id, new Set(), batch);
      expect(result).toMatchObject({ added: 0, skipped: 2, unverified: 2, errors: 0 });
      expect(batch).not.toHaveBeenCalled();
    }
  });

  it('accepts a verified personal accountDBID and rejects invalid or conflicting IDs', async () => {
    const id = 112233;
    const values: unknown[] = [id, 999999, 0, -1, 123.4, '112233', Number.MAX_SAFE_INTEGER + 1, 999999];
    setupDir(values.map((accountDBID, i) => ({
      name: i + '.wotreplay',
      buf: buildReplayBuffer({ ...BLOCK0_NORMAL, playerID: i === 7 ? id : undefined }, {
        arenaUniqueID: String(i + 1), common: { winnerTeam: 1 },
        personal: { tank: { ...BLOCK1_WIN.personal['112233'], accountDBID } },
      }),
    })));
    const batch = vi.fn();
    const result = await scanReplays('/replays', id, new Set(), batch);
    expect(result).toMatchObject({ added: 1, skipped: 7, unverified: 6 });
    expect(batch).toHaveBeenCalledWith([expect.objectContaining({ accountId: id, arenaId: '1' })]);
  });

  it('should skip replay whose arenaId is already in knownArenaIds', async () => {
    const MY_ID = 112233;
    const buf = makeReplay(MY_ID, 'known-arena');
    setupDir([{ name: '2026-01-01_known.wotreplay', buf }]);

    const knownArenaIds = new Set<string>(['known-arena']);
    const result = await scanReplays('/replays', MY_ID, knownArenaIds, () => {});

    expect(result.added).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('distinguishes a vanished replay folder from an empty scan', async () => {
    mockReaddirAsync.mockRejectedValue(Object.assign(new Error('missing'), { code: 'ENOENT' }));
    expect(await scanReplays('/nonexistent', 112233, new Set(), () => {})).toMatchObject({
      added: 0, skipped: 0, errors: 0, directoryFailure: 'missing',
    });
  });

  it('should correctly count multiple replays with mixed ownership', async () => {
    const MY_ID    = 112233;
    const OTHER_ID = 999999;

    const buf1 = makeReplay(MY_ID,    'arena-1');
    const buf2 = makeReplay(MY_ID,    'arena-2');
    const buf3 = makeReplay(OTHER_ID, 'arena-3');

    setupDir([
      { name: '2026-01-01_mine1.wotreplay',  buf: buf1 },
      { name: '2026-01-01_mine2.wotreplay',  buf: buf2 },
      { name: '2026-01-01_other.wotreplay',  buf: buf3 },
    ]);

    const result = await scanReplays('/replays', MY_ID, new Set(), () => {});

    expect(result.added).toBe(2);
    expect(result.skipped).toBe(1);
  });

  it('should exclude temp.wotreplay and replay_last_battle.wotreplay from directory listing', async () => {
    // These files are excluded by the filter in scanReplays before parsing
    const MY_ID = 112233;
    const buf = makeReplay(MY_ID, 'arena-good');

    const fileList = [
      'temp.wotreplay',
      'replay_last_battle.wotreplay',
      '2026-01-01_real.wotreplay',
    ];
    mockReaddirSync.mockReturnValue(fileList);
    mockReaddirAsync.mockResolvedValue(fileList);

    // Only the real replay gets read
    let openCallCount = 0;
    mockOpenSync.mockImplementation(() => openCallCount++);
    mockReadSync.mockImplementation(
      (fd: number, outBuf: Buffer, bufOffset: number, length: number, position: number) => {
        const slice = buf.slice(position, position + length);
        slice.copy(outBuf, bufOffset);
        return slice.length;
      },
    );
    mockCloseSync.mockReturnValue(undefined);

    const result = await scanReplays('/replays', MY_ID, new Set(), () => {});

    expect(openCallCount).toBe(1); // only the real replay was opened
    expect(result.added).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// detectAllPlayersFromReplays
// ---------------------------------------------------------------------------

describe('detectAllPlayersFromReplays', () => {
  let dir: string;
  let index = 0;
  beforeEach(() => {
    vi.clearAllMocks();
    dir = '/replays-' + ++index;
  });

  function setupDetectDir(entries: { name: string; block0: object; block1?: object }[]) {
    const files = entries.map(({ name }) => name);
    mockReaddirAsync.mockResolvedValue(files);
    mockReaddirSync.mockReturnValue(files);
    mockOpenSync.mockImplementation((name: string) => entries.findIndex(entry => name.endsWith('/' + entry.name) || name.endsWith('\\' + entry.name)));
    const buffers = entries.map(entry => buildReplayBuffer({
      dateTime: BLOCK0_NORMAL.dateTime, playerVehicle: BLOCK0_NORMAL.playerVehicle, ...entry.block0,
    }, entry.block1));
    mockReadSync.mockImplementation(
      (fd: number, buf: Buffer, offset: number, length: number, position: number) =>
        buffers[fd].copy(buf, offset, position, position + length),
    );
  }

  it('distinguishes a missing folder from a selected replay file', async () => {
    mockReaddirAsync.mockRejectedValue(Object.assign(new Error('missing'), { code: 'ENOENT' }));
    expect(await detectAllPlayersFromReplays(dir)).toEqual([]);
    await expect(inspectReplayFolder(dir)).rejects.toThrow('Folder not found');
    mockReaddirAsync.mockRejectedValue(Object.assign(new Error('file'), { code: 'ENOTDIR' }));
    await expect(inspectReplayFolder(dir)).rejects.toThrow('individual file');
  });

  it('distinguishes an empty folder from recording the last battle only', async () => {
    mockReaddirAsync.mockResolvedValue(['readme.txt', 'temp.wotreplay']);
    expect(await inspectReplayFolder(dir)).toMatchObject({ players: [], files: 0, lastOnly: false });
    mockReaddirAsync.mockResolvedValue(['replay_last_battle.wotreplay']);
    expect(await inspectReplayFolder(dir)).toMatchObject({ players: [], files: 0, lastOnly: true });
    expect(mockOpenSync).not.toHaveBeenCalled();
  });

  it('skips original Steel Hunter files without opening them or reporting a folder error', async () => {
    const files = [
      '20261122_0031_china-Ch24_Type64_SH_251_br_battle_city3.wotreplay',
      '20261122_0040_france-F43_AMC_35_SH_252_br_battle_city4.WOTREPLAY',
    ];
    mockReaddirAsync.mockResolvedValue(files);
    mockReaddirSync.mockReturnValue(files);
    expect(await inspectReplayFolder(dir)).toMatchObject({ files: 2, unsupported: 2, players: [], errors: 0, unverified: 0 });
    expect(detectPlayerFromReplays(dir)).toBeNull();
    const batch = vi.fn();
    expect(await scanReplays(dir, 112233, new Set(), batch)).toEqual({ added: 0, skipped: 2, errors: 0 });
    expect(batch).not.toHaveBeenCalled();
    expect(mockOpenSync).not.toHaveBeenCalled();
  });

  it('ignores renamed and pending Steel Hunter files but still warns on invalid Random results', async () => {
    const invalid = { ...BLOCK1_WIN, common: { winnerTeam: 12 } };
    const random = { ...BLOCK0_NORMAL, battleType: 1 };
    setupDetectDir([
      { name: 'renamed.wotreplay', block0: { ...BLOCK0_NORMAL, playerVehicle: 'china:Ch24_Type64_SH' }, block1: invalid },
      { name: 'pending.wotreplay', block0: { ...BLOCK0_NORMAL, playerID: 222, gameplayID: 'fallout' } },
      { name: 'broken.wotreplay', block0: random, block1: invalid },
      { name: 'standard.wotreplay', block0: random, block1: BLOCK1_WIN },
    ]);
    expect(await inspectReplayFolder(dir)).toMatchObject({
      files: 4, unsupported: 2, errors: 1, players: [{ accountId: 112233, reports: 1, pending: 0 }],
    });
    expect(detectPlayerFromReplays(dir)?.accountId).toBe(112233);
    const batch = vi.fn();
    const result = await scanReplays(dir, 112233, new Set(), batch);
    expect(result).toEqual({ added: 1, skipped: 2, errors: 1, errorFiles: ['broken.wotreplay'] });
    expect(batch).toHaveBeenCalledWith([expect.objectContaining({ arenaId: '9999', bonusType: 1 })]);
  });

  it('skips new modes by setup or result code before interpreting event-specific data', async () => {
    const event = { ...BLOCK0_NORMAL, playerID: 222, battleType: 9876 };
    setupDetectDir([
      { name: 'winter.wotreplay', block0: event, block1: Buffer.from('unsupported event payload') },
      { name: 'pending.wotreplay', block0: event },
      { name: 'complete.wotreplay', block0: { ...BLOCK0_NORMAL, battleType: 2 }, block1: BLOCK1_WIN },
      { name: 'result.wotreplay', block0: BLOCK0_NORMAL, block1: [{ common: { bonusType: 9877 }, personal: [] }] },
      { name: 'legacy.wotreplay', block0: BLOCK0_NORMAL, block1: BLOCK1_WIN },
    ]);
    expect(await inspectReplayFolder(dir)).toMatchObject({
      files: 5, unsupported: 4, errors: 0, players: [{ accountId: 112233, reports: 1, pending: 0 }],
    });
    const batch = vi.fn();
    expect(await scanReplays(dir, 112233, new Set(), batch)).toEqual({ added: 1, skipped: 4, errors: 0 });
    expect(batch).toHaveBeenCalledWith([expect.objectContaining({ arenaId: '9999', bonusType: undefined })]);
  });

  it('counts unique reports per player and separates pending replays', async () => {
    setupDetectDir([
      { name: 'a.wotreplay', block0: BLOCK0_NORMAL, block1: BLOCK1_WIN },
      { name: 'duplicate.wotreplay', block0: BLOCK0_NORMAL, block1: BLOCK1_WIN },
      { name: 'pending.wotreplay', block0: { ...BLOCK0_NORMAL, dateTime: '03.04.2026 12:45:00' } },
    ]);
    const result = await inspectReplayFolder(dir);
    expect(result.players).toEqual([{ playerName: 'SnipeKing', accountId: 112233, region: 'EU', reports: 1, pending: 1 }]);
    expect(detectPlayerFromReplays(dir)?.accountId).toBe(112233);
  });

  it('returns multiple owners for explicit selection, never an arbitrary first player', async () => {
    setupDetectDir([
      { name: 'a.wotreplay', block0: BLOCK0_NORMAL },
      { name: 'b.wotreplay', block0: { ...BLOCK0_NORMAL, playerID: 222, playerName: 'Beta', serverName: 'NA1' } },
    ]);
    expect((await detectAllPlayersFromReplays(dir)).map(p => p.accountId).sort()).toEqual([112233, 222]);
    expect(detectPlayerFromReplays(dir)).toBeNull();
  });

  it('updates the player menu from scans without reopening all the files', async () => {
    const a = { name: 'a.wotreplay', block0: BLOCK0_NORMAL };
    const b = { name: '20200101_0101_Beta.wotreplay', block0: { ...BLOCK0_NORMAL, playerID: 222, playerName: 'Beta' } };
    setupDetectDir([a]);
    expect(await detectAllPlayersFromReplays(dir)).toHaveLength(1);
    setupDetectDir([a, b]);
    await scanReplays(dir, 112233, new Set(), () => {}, Date.now());
    expect(await detectAllPlayersFromReplays(dir)).toHaveLength(2);
    expect(mockOpenSync).toHaveBeenCalledTimes(3);
    setupDetectDir([b]);
    await scanReplays(dir, 112233, new Set(), () => {}, Date.now());
    expect(mockOpenSync).toHaveBeenCalledTimes(3);
    expect(await detectAllPlayersFromReplays(dir)).toMatchObject([{ accountId: 222 }]);
  });

  it('imports old files after another player scans them or setup previews them', async () => {
    const file = { name: '20200101_0101_Old.wotreplay', block0: BLOCK0_NORMAL, block1: BLOCK1_WIN };
    setupDetectDir([file]);
    await scanReplays(dir, 222, new Set(), () => {});
    const scan = () => scanReplays(dir, 112233, new Set(), () => {}, Date.now());
    expect((await scan()).added).toBe(1);
    expect((await scan()).added).toBe(0);
    setupDetectDir([file, { ...file, name: '20200102_0101_Copy.wotreplay',
      block1: { ...BLOCK1_WIN, arenaUniqueID: 7654321 } }]);
    expect((await inspectReplayFolder(dir)).players[0].reports).toBe(2);
    expect((await scan()).added).toBe(2);
  });

  it('reopens pending copies after their filename falls outside the scan window', async () => {
    const file = { name: '20200101_0101_Copy.wotreplay', block0: BLOCK0_NORMAL };
    setupDetectDir([file]);
    await scanReplays(dir, 112233, new Set(), () => {});
    setupDetectDir([{ ...file, block1: BLOCK1_WIN }]);
    const batch = vi.fn();
    await scanReplays(dir, 112233, new Set(), batch, Date.now());
    expect(batch.mock.calls[0][0][0].result).toBe('win');
  });

  it('does not offer conflicting owners, missing player names, or unverified nicknames', async () => {
    setupDetectDir([
      { name: 'no-id.wotreplay', block0: { playerName: 'Ghost', serverName: 'EU1' } },
      { name: 'no-name.wotreplay', block0: { playerID: 777, serverName: 'EU1' } },
      { name: 'no-server.wotreplay', block0: { playerID: 555, playerName: 'Another' } },
      { name: 'unknown.wotreplay', block0: { ...BLOCK0_NORMAL, serverName: 'unknown' } },
      { name: 'conflict.wotreplay', block0: BLOCK0_NORMAL,
        block1: { ...BLOCK1_WIN, personal: { tank: { ...BLOCK1_WIN.personal['112233'], accountDBID: 2 } } } },
    ]);
    expect(await inspectReplayFolder(dir)).toMatchObject({ players: [], unverified: 5 });
    expect(detectPlayerFromReplays(dir)).toBeNull();
  });

  it('skips temp and last-only files and accepts accountDBID after 20 broken files', async () => {
    setupDetectDir([
      { name: 'temp.wotreplay', block0: { ...BLOCK0_NORMAL, playerID: 777 } },
      { name: 'replay_last_battle.wotreplay', block0: { ...BLOCK0_NORMAL, playerID: 555 } },
      ...Array.from({ length: 20 }, (_, i) => ({ name: 'z' + i + '.wotreplay', block0: { dateTime: 'bad' } })),
      { name: 'a.wotreplay', block0: { ...BLOCK0_NORMAL, playerID: undefined },
        block1: { ...BLOCK1_WIN, personal: { tank: { ...BLOCK1_WIN.personal['112233'], accountDBID: 306 } } } },
    ]);
    expect(await inspectReplayFolder(dir)).toMatchObject({ players: [{ accountId: 306 }], files: 21, errors: 20 });
    expect(mockOpenSync).toHaveBeenCalledTimes(21);
    expect(detectPlayerFromReplays(dir)?.accountId).toBe(306);
  });

  it.each([
    ['EU1', 'EU'], ['eu-west', 'EU'], ['NA1', 'NA'], ['na-east', 'NA'], ['ASIA1', 'ASIA'], ['SG1', 'ASIA'],
  ])('detects %s as %s', async (serverName, region) => {
    setupDetectDir([{ name: 'a.wotreplay', block0: { ...BLOCK0_NORMAL, serverName } }]);
    expect((await detectAllPlayersFromReplays(dir))[0]?.region).toBe(region);
  });
});

it('retains the first letter of an unprefixed vehicle name', () => {
  expect(formatTankName('germany:E_100')).toBe('E 100');
  expect(formatTankName('germany:G56_E_100')).toBe('E 100');
  expect(formatTankName('uk-GB123_GSOR_1006_v7')).toBe('GSOR 1006');
});
