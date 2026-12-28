import { BLOCK0_NORMAL, BLOCK1_WIN, buildReplayBuffer, makeReplay } from './replay-fixture';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// fs mock — must be hoisted before importing the module under test
// ---------------------------------------------------------------------------

 
const mockReaddirSync = vi.fn<(...args: any[]) => string[]>();
const mockReaddirAsync = vi.fn<(...args: any[]) => Promise<string[]>>();
const mockOpenSync = vi.fn<(...args: any[]) => number>();
const mockReadSync = vi.fn<(...args: any[]) => number>();
const mockCloseSync = vi.fn<(...args: any[]) => void>();
 

vi.mock('fs', () => ({
  default: {
    readdirSync: (...args: unknown[]) => mockReaddirSync(...(args as [])),
    openSync: (...args: unknown[]) => mockOpenSync(...(args as [])),
    readSync: (...args: unknown[]) => mockReadSync(...(args as [])),
    closeSync: (...args: unknown[]) => mockCloseSync(...(args as [])),
    promises: {
      readdir: (...args: unknown[]) => mockReaddirAsync(...(args as [])),
    },
  },
}));

// Import AFTER mocks are set up
import { scanReplays } from '../main/services/replay-parser';

// ---------------------------------------------------------------------------
// scanReplays — async fs.promises.readdir usage
// ---------------------------------------------------------------------------

describe('scanReplays — async filesystem operations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should use fs.promises.readdir (not readdirSync) to list replays', async () => {
    const MY_ID = 112233;
    const buf = buildReplayBuffer(BLOCK0_NORMAL, BLOCK1_WIN);

    // Setup async mock
    mockReaddirAsync.mockResolvedValue(['2026-01-01_battle.wotreplay']);

    let openCallCount = 0;
    mockOpenSync.mockImplementation(() => openCallCount++);
    mockReadSync.mockImplementation(
      (_fd: number, outBuf: Buffer, bufOffset: number, length: number, position: number) => {
        const slice = buf.slice(position, position + length);
        slice.copy(outBuf, bufOffset);
        return slice.length;
      },
    );
    mockCloseSync.mockReturnValue(undefined);

    // Call scanReplays which should use fs.promises.readdir
    const result = await scanReplays('/replays', MY_ID, new Set(), () => {});

    // Verify that async readdir was called, not sync readdirSync
    expect(mockReaddirAsync).toHaveBeenCalledWith('/replays');
    // readdirSync should NOT have been called
    expect(mockReaddirSync).not.toHaveBeenCalled();
    expect(result.added).toBe(1);
  });

  it('should handle fs.promises.readdir rejection gracefully (directory does not exist)', async () => {
    mockReaddirAsync.mockRejectedValue(new Error('ENOENT: no such file or directory'));

    const result = await scanReplays('/nonexistent', 112233, new Set(), () => {});

    expect(result.added).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.errors).toBe(0);
  });

  it('should handle fs.promises.readdir rejection gracefully (permission denied)', async () => {
    mockReaddirAsync.mockRejectedValue(new Error('EACCES: permission denied'));

    const result = await scanReplays('/protected', 112233, new Set(), () => {});

    expect(result.added).toBe(0);
    expect(result.skipped).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// scanReplays — arena_id filtering with knownArenaIds Set
// ---------------------------------------------------------------------------

describe('scanReplays — arena_id deduplication', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function setupDir(entries: Array<{ name: string; buf: Buffer }>): void {
    mockReaddirAsync.mockResolvedValue(entries.map(e => e.name));
    const allBufs = entries.map(e => e.buf);

    let fileIdx = 0;
    mockOpenSync.mockImplementation(() => {
      const idx = fileIdx;
      fileIdx++;
      return idx;
    });

    mockReadSync.mockImplementation(
      (fd: number, outBuf: Buffer, bufOffset: number, length: number, position: number) => {
        const src = allBufs[fd];
        if (!src) return 0;
        const slice = src.slice(position, position + length);
        slice.copy(outBuf, bufOffset);
        return slice.length;
      },
    );

    mockCloseSync.mockReturnValue(undefined);
  }

  it('should skip replay whose arenaId is already in knownArenaIds Set', async () => {
    const MY_ID = 112233;
    const buf = makeReplay(MY_ID, 'known-arena-123');
    setupDir([{ name: '2026-01-01_known.wotreplay', buf }]);

    const knownArenaIds = new Set<string>(['known-arena-123']);
    const result = await scanReplays('/replays', MY_ID, knownArenaIds, () => {});

    expect(result.added).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('should add replay whose arenaId is NOT in knownArenaIds Set', async () => {
    const MY_ID = 112233;
    const buf = makeReplay(MY_ID, 'new-arena-456');
    setupDir([{ name: '2026-01-01_new.wotreplay', buf }]);

    const knownArenaIds = new Set<string>();
    const batches: unknown[] = [];
    const result = await scanReplays('/replays', MY_ID, knownArenaIds, b => batches.push(b));

    expect(result.added).toBe(1);
    expect(result.skipped).toBe(0);
    expect(batches.length).toBe(1);
  });

  it('should add scanned arena_ids to the knownArenaIds Set during scan', async () => {
    const MY_ID = 112233;
    const buf1 = makeReplay(MY_ID, 'arena-X');
    const buf2 = makeReplay(MY_ID, 'arena-Y');
    setupDir([
      { name: '2026-01-01_x.wotreplay', buf: buf1 },
      { name: '2026-01-01_y.wotreplay', buf: buf2 },
    ]);

    const knownArenaIds = new Set<string>();
    const result = await scanReplays('/replays', MY_ID, knownArenaIds, () => {});

    expect(result.added).toBe(2);
    expect(knownArenaIds.has('arena-X')).toBe(true);
    expect(knownArenaIds.has('arena-Y')).toBe(true);
  });

  it('should not count the same arena_id twice in a single scan', async () => {
    const MY_ID = 112233;
    // Both replays have the same arena_id (shouldn't happen in practice, but test the logic)
    const buf = makeReplay(MY_ID, 'arena-same');
    setupDir([
      { name: '2026-01-01_a.wotreplay', buf },
      { name: '2026-01-01_b.wotreplay', buf },
    ]);

    const knownArenaIds = new Set<string>();
    const result = await scanReplays('/replays', MY_ID, knownArenaIds, () => {});

    // First replay added, second skipped (because arena_id was added to Set after first)
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// scanReplays — batch size and callback invocation
// ---------------------------------------------------------------------------

describe('scanReplays — batch callback behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function setupDirWithCount(count: number): void {
    const entries = Array.from({ length: count }, (_, i) => ({
      name: `2026-01-01_${i}.wotreplay`,
      buf: makeReplay(112233, `arena-${i}`),
    }));

    mockReaddirAsync.mockResolvedValue(entries.map(e => e.name));
    const allBufs = entries.map(e => e.buf);

    let fileIdx = 0;
    mockOpenSync.mockImplementation(() => {
      const idx = fileIdx;
      fileIdx++;
      return idx;
    });

    mockReadSync.mockImplementation(
      (fd: number, outBuf: Buffer, bufOffset: number, length: number, position: number) => {
        const src = allBufs[fd];
        if (!src) return 0;
        const slice = src.slice(position, position + length);
        slice.copy(outBuf, bufOffset);
        return slice.length;
      },
    );

    mockCloseSync.mockReturnValue(undefined);
  }

  it('should invoke onBatch when batch reaches 100 replays', async () => {
    setupDirWithCount(100);

    const batches: unknown[] = [];
    const result = await scanReplays('/replays', 112233, new Set(), b => batches.push(b));

    expect(result.added).toBe(100);
    expect(batches.length).toBe(1);  // One full batch of 100
    expect(Array.isArray(batches[0])).toBe(true);
    if (Array.isArray(batches[0])) {
      expect((batches[0] as any[]).length).toBe(100);
    }
  });

  it('should invoke onBatch with remaining replays when count < 100', async () => {
    setupDirWithCount(50);

    const batches: unknown[] = [];
    const result = await scanReplays('/replays', 112233, new Set(), b => batches.push(b));

    expect(result.added).toBe(50);
    expect(batches.length).toBe(1);
    if (Array.isArray(batches[0])) {
      expect((batches[0] as any[]).length).toBe(50);
    }
  });

  it('should invoke onBatch twice when count is 150 (batch of 100 + batch of 50)', async () => {
    setupDirWithCount(150);

    const batches: unknown[] = [];
    const result = await scanReplays('/replays', 112233, new Set(), b => batches.push(b));

    expect(result.added).toBe(150);
    expect(batches.length).toBe(2);
    if (Array.isArray(batches[0])) {
      expect((batches[0] as any[]).length).toBe(100);
    }
    if (Array.isArray(batches[1])) {
      expect((batches[1] as any[]).length).toBe(50);
    }
  });

  it('should not invoke onBatch if no replays are added', async () => {
    const buf = makeReplay(112233, 'arena-1');
    mockReaddirAsync.mockResolvedValue(['2026-01-01_1.wotreplay']);

    let openCallCount = 0;
    mockOpenSync.mockImplementation(() => openCallCount++);
    mockReadSync.mockImplementation(
      (_fd: number, outBuf: Buffer, bufOffset: number, length: number, position: number) => {
        const slice = buf.slice(position, position + length);
        slice.copy(outBuf, bufOffset);
        return slice.length;
      },
    );
    mockCloseSync.mockReturnValue(undefined);

    const knownArenaIds = new Set<string>(['arena-1']);
    const batches: unknown[] = [];
    const result = await scanReplays('/replays', 112233, knownArenaIds, b => batches.push(b));

    expect(result.added).toBe(0);
    expect(result.skipped).toBe(1);
    expect(batches.length).toBe(0);  // No batches since nothing was added
  });
});

// ---------------------------------------------------------------------------
// scanReplays — returns correct ScanResult
// ---------------------------------------------------------------------------

describe('scanReplays — ScanResult accuracy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return added, skipped, and errors correctly', async () => {
    const MY_ID = 112233;
    const OTHER_ID = 999999;

    const buf1 = makeReplay(MY_ID, 'arena-1');
    const buf2 = makeReplay(MY_ID, 'arena-2');
    const buf3 = makeReplay(OTHER_ID, 'arena-3');

    mockReaddirAsync.mockResolvedValue([
      '2026-01-01_1.wotreplay',
      '2026-01-01_2.wotreplay',
      '2026-01-01_3.wotreplay',
    ]);

    const allBufs = [buf1, buf2, buf3];
    let fileIdx = 0;
    mockOpenSync.mockImplementation(() => {
      const idx = fileIdx;
      fileIdx++;
      return idx;
    });

    mockReadSync.mockImplementation(
      (fd: number, outBuf: Buffer, bufOffset: number, length: number, position: number) => {
        const src = allBufs[fd];
        if (!src) return 0;
        const slice = src.slice(position, position + length);
        slice.copy(outBuf, bufOffset);
        return slice.length;
      },
    );
    mockCloseSync.mockReturnValue(undefined);

    const result = await scanReplays('/replays', MY_ID, new Set(), () => {});

    expect(result.added).toBe(2);     // arena-1 and arena-2
    expect(result.skipped).toBe(1);   // arena-3 (wrong player)
    expect(result.errors).toBe(0);
  });
});
