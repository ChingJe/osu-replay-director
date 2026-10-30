import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetLibrary } from '@ord/server';
import { solidPng } from '../../../test-support/images.ts';
import { assetDialogOptions, createAssetHandlers } from '../src/asset-handlers.ts';
import { isValidRequest } from '../src/dispatcher.ts';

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
  return { handlers: createAssetHandlers({ assets, showOpenDialog }), showOpenDialog };
}

describe('asset handlers', () => {
  it('add the picture chosen in the open dialog, which lists only the kinds asked for', async () => {
    const file = path.join(root, 'logo.png');
    await writeFile(file, solidPng(2, 2, [9, 9, 9, 255]));
    const { handlers, showOpenDialog } = setup([file]);
    const added = await handlers['dialog.pickAsset']({ types: ['png', 'gif'] });
    expect(added).toMatchObject({ type: 'png', name: 'logo.png' });
    expect(showOpenDialog).toHaveBeenCalledWith({
      title: 'Choose a picture',
      properties: ['openFile'],
      filters: [{ name: 'Pictures', extensions: ['png', 'gif'] }],
    });
    expect(await handlers['assets.list']({})).toEqual([added]);
    expect(await handlers['assets.removeUnused']({ keep: [] })).toEqual({ removed: 1 });
  });

  it('answer null when the dialog is cancelled', async () => {
    const { handlers } = setup([]);
    expect(await handlers['dialog.pickAsset']({ types: ['png'] })).toBeNull();
  });

  it('list both extensions of JPEG', () => {
    expect(assetDialogOptions(['jpeg']).filters[0]!.extensions).toEqual(['jpg', 'jpeg']);
  });

  it('take only pictures of known kinds and lists of hashes', () => {
    const hash = 'a'.repeat(64);
    expect(isValidRequest('dialog.pickAsset', { types: ['png', 'webp'] })).toBe(true);
    for (const bad of [
      { types: [] },
      { types: ['svg'] },
      { types: ['mp4'] },
      { types: ['png', 'png'] },
      {},
    ]) {
      expect(isValidRequest('dialog.pickAsset', bad), JSON.stringify(bad)).toBe(false);
    }
    expect(isValidRequest('assets.removeUnused', { keep: [hash] })).toBe(true);
    for (const bad of [{ keep: ['../x'] }, { keep: [hash.toUpperCase()] }, { keep: hash }]) {
      expect(isValidRequest('assets.removeUnused', bad), JSON.stringify(bad)).toBe(false);
    }
    expect(isValidRequest('assets.list', {})).toBe(true);
    expect(isValidRequest('assets.list', { path: '/x' })).toBe(false);
  });
});
