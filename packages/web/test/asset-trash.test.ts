/**
 * Deleting a file from the library: it goes to the system's trash at once, with nothing to take
 * back, and the views are told when it is gone.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

const { hasAsset, knownAssets, onAssetsChanged, refreshAssets } =
  await import('../src/assets/asset-catalogue.ts');
const { trashAsset } = await import('../src/assets/trash-asset.ts');

const SHA = 'a'.repeat(64);
const info = (sha256: string): AssetInfo => ({
  sha256,
  type: 'png',
  name: 'logo.png',
  bytes: 1,
  durationMs: null,
  lastUsedMs: 0,
});

const trashCalls = (): unknown[] => calls.filter((c) => c.channel === 'assets.trash');

beforeEach(async () => {
  calls.length = 0;
  trashFails = null;
  hold = null;
  listHold = null;
  listing = [info(SHA)];
  await refreshAssets();
});

describe('a file deleted from the library', () => {
  it('goes to the trash at once, and is gone from the library', async () => {
    expect(hasAsset(SHA)).toBe(true);
    expect(await trashAsset(SHA, 'logo.png')).toBeNull();
    expect(trashCalls()).toEqual([{ channel: 'assets.trash', request: { sha256: SHA } }]);
    expect(hasAsset(SHA)).toBe(false);
    expect(knownAssets().has(SHA)).toBe(false);
  });

  it('is still there, with nothing moved, until the call is answered', async () => {
    let release: () => void = () => {};
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const moving = trashAsset(SHA, 'logo.png');
    await Promise.resolve();
    expect(hasAsset(SHA)).toBe(true);
    release();
    expect(await moving).toBeNull();
    expect(hasAsset(SHA)).toBe(false);
  });

  it('tells the views once it has gone', async () => {
    let told = 0;
    const stop = onAssetsChanged(() => told++);
    await trashAsset(SHA, 'logo.png');
    expect(told).toBe(1);
    stop();
  });

  it('is not brought back by a listing that began before it was moved', async () => {
    let release: () => void = () => {};
    listHold = new Promise<void>((resolve) => {
      release = resolve;
    });
    // A listing starts now, while the file is still in the folder, and answers late.
    const stale = refreshAssets();
    const moving = trashAsset(SHA, 'logo.png');
    // The move is answered first; then the late listing, which still holds the file.
    await vi.waitFor(() => expect(trashCalls()).toHaveLength(1));
    release();
    expect(await moving).toBeNull();
    await stale;
    expect(hasAsset(SHA)).toBe(false);
  });

  it('is kept, and there still, when an export is reading it', async () => {
    trashFails = { code: 'IN_USE' };
    expect(await trashAsset(SHA, 'logo.png')).toBe(
      'Could not move “logo.png” to the trash: it is in use (an export may be reading it). It is kept.',
    );
    expect(hasAsset(SHA)).toBe(true);
  });

  it('is kept, and there still, when the trash fails for another reason', async () => {
    trashFails = { code: 'INTERNAL' };
    expect(await trashAsset(SHA, 'logo.png')).toContain('It is kept.');
    expect(hasAsset(SHA)).toBe(true);
  });

  it('says so when the library no longer had it', async () => {
    trashFails = { code: 'NOT_FOUND' };
    expect(await trashAsset(SHA, 'logo.png')).toBe('“logo.png” was already gone from the library.');
  });

  it('does not touch the other files', async () => {
    const other = 'b'.repeat(64);
    listing = [info(SHA), info(other)];
    await refreshAssets();
    await trashAsset(SHA, 'logo.png');
    expect(hasAsset(other)).toBe(true);
  });
});
