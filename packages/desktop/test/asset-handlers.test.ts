import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetLibrary } from '@ord/server';
import { solidPng } from '../../../test-support/images.ts';
import { makeWebm } from '../../../test-support/videos.ts';
import { assetDialogOptions, createAssetHandlers } from '../src/handlers/asset-handlers.ts';
import { isValidRequest } from '../src/ipc/dispatcher.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-asset-handlers-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function setup(picked: string[]) {
  const assets = new AssetLibrary({
    folder: () => path.join(root, 'assets'),
    inUse: async () => [],
    // Past the minutes a file just added is kept for.
    now: () => Date.now() + 60 * 60 * 1000,
  });
  const showOpenDialog = vi.fn(async () => picked);
  const trashItem = vi.fn(async () => {});
  return {
    trashItem,
    handlers: createAssetHandlers({
      assets,
      assetUsage: async () => [],
      trashItem,
      showOpenDialog,
    }),
    showOpenDialog,
  };
}

describe('asset handlers', () => {
  it('add the picture chosen in the open dialog, which lists only the kinds asked for', async () => {
    const file = path.join(root, 'logo.png');
    await writeFile(file, solidPng(2, 2, [9, 9, 9, 255]));
    const { handlers, showOpenDialog, trashItem } = setup([file]);
    const added = await handlers['dialog.pickAsset']({ types: ['png', 'gif'] });
    expect(added).toMatchObject({ type: 'png', name: 'logo.png' });
    expect(showOpenDialog).toHaveBeenCalledWith(
      {
        title: 'Choose a picture',
        properties: ['openFile'],
        filters: [{ name: 'Pictures', extensions: ['png', 'gif'] }],
      },
      'add-asset',
    );
    expect(await handlers['assets.list']({})).toEqual([added]);
    expect(await handlers['assets.unused']({ keep: [] })).toEqual({
      files: [{ sha256: added!.sha256, name: 'logo.png', bytes: added!.bytes, linked: false }],
      kept: [],
    });
    expect(await handlers['assets.removeUnused']({ keep: [], only: null })).toEqual({ removed: 1 });
    expect(trashItem).toHaveBeenCalledExactlyOnceWith(
      path.join(root, 'assets', `${added!.sha256}.png`),
    );
  });

  it('remove only the unused files the user was shown', async () => {
    const { handlers, trashItem } = setup([]);
    const [shown, other] = [
      await handlers['assets.addPicture']({ png: solidPng(2, 2, [1, 1, 1, 255]), name: 'a.png' }),
      await handlers['assets.addPicture']({ png: solidPng(2, 2, [2, 2, 2, 255]), name: 'b.png' }),
    ];
    const only = [shown.sha256];
    expect(await handlers['assets.removeUnused']({ keep: [], only })).toEqual({ removed: 1 });
    expect(trashItem.mock.calls).toEqual([[path.join(root, 'assets', `${shown.sha256}.png`)]]);
    expect(other.sha256).not.toBe(shown.sha256);
  });

  it('answer null when the dialog is cancelled', async () => {
    const { handlers } = setup([]);
    expect(await handlers['dialog.pickAsset']({ types: ['png'] })).toBeNull();
  });

  it('add the video chosen, from a dialog that lists videos', async () => {
    const file = path.join(root, 'clip.webm');
    await writeFile(file, makeWebm({ frames: [{ time: 0, key: true, size: 8 }] }));
    const { handlers, showOpenDialog } = setup([file]);
    const added = await handlers['dialog.pickAsset']({ types: ['mp4', 'webm'] });
    expect(added).toMatchObject({ type: 'webm', name: 'clip.webm' });
    expect(showOpenDialog).toHaveBeenCalledWith(
      {
        title: 'Choose a video',
        properties: ['openFile'],
        filters: [{ name: 'Videos', extensions: ['mp4', 'm4v', 'webm'] }],
      },
      'add-asset',
    );
  });

  it('list both extensions of JPEG', () => {
    expect(assetDialogOptions(['jpeg']).filters[0]!.extensions).toEqual(['jpg', 'jpeg']);
    expect(assetDialogOptions(['png', 'mp4']).title).toBe('Choose a file');
  });

  it('take only files of known kinds and lists of hashes', () => {
    const hash = 'a'.repeat(64);
    expect(isValidRequest('dialog.pickAsset', { types: ['png', 'webp'] })).toBe(true);
    expect(isValidRequest('dialog.pickAsset', { types: ['mp4', 'webm'] })).toBe(true);
    for (const bad of [
      { types: [] },
      { types: ['svg'] },
      { types: ['avi'] },
      { types: ['png', 'png'] },
      {},
    ]) {
      expect(isValidRequest('dialog.pickAsset', bad), JSON.stringify(bad)).toBe(false);
    }
    expect(isValidRequest('assets.unused', { keep: [hash] })).toBe(true);
    for (const bad of [{ keep: ['../x'] }, { keep: [hash.toUpperCase()] }, { keep: hash }]) {
      expect(isValidRequest('assets.unused', bad), JSON.stringify(bad)).toBe(false);
      expect(
        isValidRequest('assets.removeUnused', { ...bad, only: null }),
        JSON.stringify(bad),
      ).toBe(false);
    }
    // Removing: everything unused (null), or only the files the user was shown.
    expect(isValidRequest('assets.removeUnused', { keep: [hash], only: null })).toBe(true);
    expect(isValidRequest('assets.removeUnused', { keep: [], only: [hash] })).toBe(true);
    for (const bad of [{ keep: [] }, { keep: [], only: ['../x'] }, { keep: [], only: hash }]) {
      expect(isValidRequest('assets.removeUnused', bad), JSON.stringify(bad)).toBe(false);
    }
    expect(isValidRequest('assets.list', {})).toBe(true);
    expect(isValidRequest('assets.list', { path: '/x' })).toBe(false);
    // Usage: some files, or every file (null); trashing: one hash and nothing else.
    expect(isValidRequest('assets.usage', { sha256: [hash], places: false })).toBe(true);
    expect(isValidRequest('assets.usage', { sha256: [], places: true })).toBe(true);
    expect(isValidRequest('assets.usage', { sha256: null, places: false })).toBe(true);
    for (const bad of [
      {},
      { sha256: [hash] },
      { sha256: hash, places: false },
      { sha256: ['../x'], places: false },
      { sha256: [hash], places: 'yes' },
      { sha256: [hash], places: false, keep: [] },
    ]) {
      expect(isValidRequest('assets.usage', bad), JSON.stringify(bad)).toBe(false);
    }
    expect(isValidRequest('assets.trash', { sha256: hash })).toBe(true);
    for (const bad of [
      {},
      { sha256: null },
      { sha256: [hash] },
      { sha256: '../x' },
      { sha256: hash.toUpperCase() },
      { sha256: hash, path: '/x' },
    ]) {
      expect(isValidRequest('assets.trash', bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('add a picture the page made, under its name', async () => {
    const { handlers } = setup([]);
    const png = solidPng(4, 2, [9, 8, 7, 255]);
    const added = await handlers['assets.addPicture']({ png, name: '1m02-345 Song.png' });
    expect(added).toMatchObject({ type: 'png', name: '1m02-345 Song.png', bytes: png.length });
    expect(await handlers['assets.list']({})).toEqual([added]);
    // The same picture again is the file that is there, with the name it had.
    expect(await handlers['assets.addPicture']({ png, name: 'Other.png' })).toMatchObject({
      sha256: added.sha256,
      name: '1m02-345 Song.png',
    });
  });

  it('refuse to add bytes that are not a PNG picture', async () => {
    const { handlers } = setup([]);
    for (const png of [new Uint8Array(), new Uint8Array([1, 2, 3])]) {
      await expect(handlers['assets.addPicture']({ png, name: 'a.png' })).rejects.toMatchObject({
        code: 'UNSUPPORTED_TYPE',
      });
    }
    expect(await handlers['assets.list']({})).toEqual([]);
    const png = solidPng(1, 1, [0, 0, 0, 255]);
    expect(isValidRequest('assets.addPicture', { png, name: 'a.png' })).toBe(true);
    for (const bad of [
      {},
      { png },
      { png: 'x', name: 'a.png' },
      { png, name: 1 },
      { png, name: 'x'.repeat(256) },
      { png, name: 'a.png', path: '/x' },
    ]) {
      expect(isValidRequest('assets.addPicture', bad)).toBe(false);
    }
  });

  it('answer the usage the context tells, and ask for the files named', async () => {
    const hash = 'a'.repeat(64);
    const usage = [{ sha256: hash, projects: [], layoutPresets: [], queuedJobs: 1, unreadable: 0 }];
    const asked: unknown[] = [];
    const assets = new AssetLibrary({
      folder: () => path.join(root, 'assets'),
      inUse: async () => [],
    });
    const handlers = createAssetHandlers({
      assets,
      assetUsage: async (sha256, places) => {
        asked.push([sha256, places]);
        return usage;
      },
      trashItem: async () => {},
      showOpenDialog: async () => [],
    });
    expect(await handlers['assets.usage']({ sha256: [hash], places: true })).toEqual(usage);
    expect(await handlers['assets.usage']({ sha256: null, places: false })).toEqual(usage);
    expect(asked).toEqual([
      [[hash], true],
      [null, false],
    ]);
  });

  it('move a file of the folder to the trash the context has, and tell NOT_FOUND for another', async () => {
    const file = path.join(root, 'logo.png');
    await writeFile(file, solidPng(2, 2, [9, 9, 9, 255]));
    const trashed: string[] = [];
    const assets = new AssetLibrary({
      folder: () => path.join(root, 'assets'),
      inUse: async () => [],
      now: () => Date.now() + 60 * 60 * 1000,
    });
    const handlers = createAssetHandlers({
      assets,
      assetUsage: async () => [],
      trashItem: async (item) => {
        trashed.push(path.basename(item));
        await rm(item);
      },
      showOpenDialog: async () => [file],
    });
    const added = await handlers['dialog.pickAsset']({ types: ['png'] });
    expect(await handlers['assets.trash']({ sha256: added!.sha256 })).toBeNull();
    expect(trashed).toEqual([`${added!.sha256}.png`]);
    expect(await handlers['assets.list']({})).toEqual([]);
    await expect(handlers['assets.trash']({ sha256: added!.sha256 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
