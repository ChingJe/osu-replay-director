/**
 * Deleting a file from the library: it counts as missing at once, can be taken back for a few
 * seconds, and only then goes to the system's trash.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetInfo } from '@ord/core';

const calls: { channel: string; request: unknown }[] = [];
let listing: AssetInfo[] = [];
let trashFails: { code: string } | null = null;
/** While set, a call of `assets.trash` waits for it (the move is under way). */
let hold: Promise<void> | null = null;
/** While set, a listing waits for it before it answers. */
let listHold: Promise<void> | null = null;

vi.mock('../src/ipc.ts', () => {
  class IpcCallError extends Error {
    readonly code: string | null;
    constructor(code: string | null, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    IpcCallError,
    call: vi.fn(async (channel: string, request: unknown) => {
      calls.push({ channel, request });
      if (channel === 'assets.list') {
        // What the folder holds when asked; the answer may come later.
        const snapshot = [...listing];
        await listHold;
        return snapshot;
      }
      if (channel === 'assets.trash') {
        await hold;
        if (trashFails !== null) throw new IpcCallError(trashFails.code, 'refused');
        listing = listing.filter(
          (asset) => asset.sha256 !== (request as { sha256: string }).sha256,
        );
        return null;
      }
      throw new Error(`unexpected ${channel}`);
    }),
  };
});

const { availableAssets, hasAsset, onAssetsChanged, refreshAssets } =
  await import('../src/assets/asset-catalogue.ts');
const { GRACE_MS, settleTrashes, startTrash, takeBack, undoTrash } =
  await import('../src/assets/trash-queue.ts');

const SHA = 'a'.repeat(64);
const info = (sha256: string): AssetInfo => ({
  sha256,
  type: 'png',
  name: 'logo.png',
  bytes: 1,
  durationMs: null,
});

const trashCalls = (): unknown[] => calls.filter((c) => c.channel === 'assets.trash');

beforeEach(async () => {
  vi.useFakeTimers();
  calls.length = 0;
  trashFails = null;
  hold = null;
  listHold = null;
  listing = [info(SHA)];
  await refreshAssets();
});

afterEach(async () => {
  await settleTrashes();
  vi.useRealTimers();
});

describe('a file deleted from the library', () => {
  it('counts as missing at once, though the folder still has it', () => {
    expect(hasAsset(SHA)).toBe(true);
    startTrash(SHA, 'logo.png', () => {});
    expect(hasAsset(SHA)).toBe(false);
    expect(trashCalls()).toEqual([]);
  });

  it('tells the views, when it is deleted and when it is taken back', () => {
    let told = 0;
    const stop = onAssetsChanged(() => told++);
    startTrash(SHA, 'logo.png', () => {});
    expect(told).toBe(1);
    expect(undoTrash(SHA)).toBe(true);
    expect(told).toBe(2);
    stop();
  });

  it('is left out of the files an export job is made from, as the preview treats it', () => {
    expect(availableAssets().has(SHA)).toBe(true);
    startTrash(SHA, 'logo.png', () => {});
    expect(availableAssets().has(SHA)).toBe(false);
    expect(undoTrash(SHA)).toBe(true);
    expect(availableAssets().has(SHA)).toBe(true);
  });

  it('is there again, and never trashed, when the deletion is taken back in time', async () => {
    const settled = vi.fn();
    startTrash(SHA, 'logo.png', settled);
    await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
    expect(undoTrash(SHA)).toBe(true);
    expect(hasAsset(SHA)).toBe(true);
    await vi.advanceTimersByTimeAsync(GRACE_MS * 2);
    expect(trashCalls()).toEqual([]);
    expect(settled).not.toHaveBeenCalled();
  });

  it('goes to the trash once the time is up, and a late undo does nothing', async () => {
    const settled = vi.fn();
    startTrash(SHA, 'logo.png', settled);
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    expect(trashCalls()).toEqual([{ channel: 'assets.trash', request: { sha256: SHA } }]);
    expect(undoTrash(SHA)).toBe(false);
    expect(settled).toHaveBeenCalledWith(null);
    // The library was read again: the file is gone, not merely hidden.
    expect(hasAsset(SHA)).toBe(false);
    await vi.advanceTimersByTimeAsync(GRACE_MS * 2);
    expect(trashCalls()).toHaveLength(1);
  });

  it('cannot be taken back once the move is under way', async () => {
    let release: () => void = () => {};
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const settled = vi.fn();
    startTrash(SHA, 'logo.png', settled);
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    expect(trashCalls()).toHaveLength(1);
    expect(undoTrash(SHA)).toBe(false);
    // Still counted as missing while the move finishes.
    expect(hasAsset(SHA)).toBe(false);
    release();
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toHaveBeenCalledWith(null);
    expect(hasAsset(SHA)).toBe(false);
  });

  it('says so when the deletion is taken back too late, and takes it back in time without a word', async () => {
    startTrash(SHA, 'logo.png', () => {});
    expect(takeBack(SHA, 'logo.png')).toBeNull();
    expect(hasAsset(SHA)).toBe(true);
    let release: () => void = () => {};
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    startTrash(SHA, 'logo.png', () => {});
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    expect(takeBack(SHA, 'logo.png')).toContain('Too late');
    expect(takeBack(SHA, 'logo.png')).toContain('logo.png');
    release();
    await vi.advanceTimersByTimeAsync(10);
  });

  it('is not brought back by a listing that began before it was moved', async () => {
    let release: () => void = () => {};
    listHold = new Promise<void>((resolve) => {
      release = resolve;
    });
    startTrash(SHA, 'logo.png', () => {});
    // A listing starts now, while the file is still in the folder, and answers late.
    const stale = refreshAssets();
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    expect(trashCalls()).toHaveLength(1);
    release();
    await stale;
    await vi.advanceTimersByTimeAsync(10);
    expect(hasAsset(SHA)).toBe(false);
    expect(availableAssets().has(SHA)).toBe(false);
  });

  it('goes to the trash at once when the studio is left, whatever time is left', async () => {
    const settled = vi.fn();
    startTrash(SHA, 'logo.png', settled);
    await settleTrashes();
    expect(trashCalls()).toHaveLength(1);
    expect(settled).toHaveBeenCalledWith(null);
    expect(undoTrash(SHA)).toBe(false);
  });

  it('is kept, and there again, when an export is reading it', async () => {
    trashFails = { code: 'IN_USE' };
    const settled = vi.fn();
    startTrash(SHA, 'logo.png', settled);
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    expect(settled).toHaveBeenCalledOnce();
    expect(settled.mock.calls[0]![0]).toBe(
      'Could not move “logo.png” to the trash: it is in use (an export may be reading it). It is kept.',
    );
    expect(hasAsset(SHA)).toBe(true);
  });

  it('is kept, and there again, when the trash fails for another reason', async () => {
    trashFails = { code: 'INTERNAL' };
    const settled = vi.fn();
    startTrash(SHA, 'logo.png', settled);
    await settleTrashes();
    expect(settled.mock.calls[0]![0]).toContain('It is kept.');
    expect(hasAsset(SHA)).toBe(true);
  });

  it('is deleted once, however often it is asked', async () => {
    startTrash(SHA, 'logo.png', () => {});
    startTrash(SHA, 'logo.png', () => {});
    await settleTrashes();
    expect(trashCalls()).toHaveLength(1);
  });

  it('does not touch the other files', async () => {
    const other = 'b'.repeat(64);
    listing = [info(SHA), info(other)];
    await refreshAssets();
    startTrash(SHA, 'logo.png', () => {});
    expect(hasAsset(other)).toBe(true);
    await settleTrashes();
    expect(hasAsset(other)).toBe(true);
  });
});
