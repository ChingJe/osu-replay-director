import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { discard, makeTempRoot, removeTempRoot } from './helpers.ts';

const DAY = 24 * 60 * 60 * 1000;

let root: string;
let folder: string;
let now: number;

function library(): AssetLibrary {
  return new AssetLibrary({ folder: () => folder, inUse: async () => [], now: () => now });
}

/** A picture added and recorded, as an import leaves it: a name in `names.json` and a record in `media.json`. */
async function addRecorded(assets: AssetLibrary): Promise<string> {
  const file = path.join(root, 'logo.png');
  await writeFile(file, TINY_PNG);
  const { sha256 } = await assets.addFile(file, ['png']);
  await assets.links.recordFile(sha256, {
    origin: 'logo.png',
    converted: null,
    sounds: { tracks: [], mix: false },
    source: null,
  });
  return sha256;
}

async function names(): Promise<Record<string, string>> {
  return JSON.parse(await readFile(path.join(folder, 'names.json'), 'utf8')) as Record<
    string,
    string
  >;
}

/** The file is gone from the folder (the trash was emptied). */
async function empty(sha256: string): Promise<void> {
  await rm(path.join(folder, `${sha256}.png`));
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  now = Date.now();
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('forgetting the records of files that are gone', () => {
  it('"Remove unused files" forgets a file gone from the folder for 30 days, no earlier', async () => {
    const assets = library();
    const sha256 = await addRecorded(assets);
    await empty(sha256);
    await assets.removeUnused([], discard);
    // The record is still there while the file is gone: a restore would find its name.
    expect(await names()).toHaveProperty(sha256);
    expect(await assets.links.fileRecord(sha256)).not.toBeNull();
    now += 30 * DAY;
    // Nothing is removed from the folder, so nothing is counted.
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
    expect(await names()).toEqual({});
    expect(await assets.links.fileRecord(sha256)).toBeNull();
  });

  it('keeps the records of the files the folder holds', async () => {
    const assets = library();
    const sha256 = await addRecorded(assets);
    now += 2 * 60 * 60 * 1000;
    await assets.removeUnused([sha256], discard);
    expect(await names()).toHaveProperty(sha256);
    expect(await assets.links.fileRecord(sha256)).not.toBeNull();
  });

  it('forgets a record at startup only once the file has been gone for 30 days', async () => {
    const assets = library();
    const sha256 = await addRecorded(assets);
    await empty(sha256);
    // First seen missing now; not forgotten.
    await assets.forgetLongMissing();
    expect(await names()).toHaveProperty(sha256);
    now += 29 * DAY;
    await assets.forgetLongMissing();
    expect(await names()).toHaveProperty(sha256);
    expect(await assets.links.fileRecord(sha256)).not.toBeNull();
    now += 1 * DAY;
    await assets.forgetLongMissing();
    expect(await names()).toEqual({});
    expect(await assets.links.fileRecord(sha256)).toBeNull();
  });

  it('still knows a file restored within the 30 days, and starts counting again if it goes again', async () => {
    const assets = library();
    const sha256 = await addRecorded(assets);
    const kept = path.join(root, 'kept.png');
    await rename(path.join(folder, `${sha256}.png`), kept);
    await assets.forgetLongMissing();
    now += 20 * DAY;
    await rename(kept, path.join(folder, `${sha256}.png`));
    await assets.forgetLongMissing();
    expect(await assets.list()).toMatchObject([{ sha256, name: 'logo.png' }]);
    // Gone again: the 20 days before do not count.
    await empty(sha256);
    await assets.forgetLongMissing();
    now += 20 * DAY;
    await assets.forgetLongMissing();
    expect(await names()).toHaveProperty(sha256);
    now += 10 * DAY;
    await assets.forgetLongMissing();
    expect(await names()).toEqual({});
  });

  it('never touches a file, and does nothing when the folder cannot be read', async () => {
    const assets = library();
    const sha256 = await addRecorded(assets);
    const held = path.join(folder, `${TINY_PNG_SHA256}.png`);
    now += 60 * DAY;
    await assets.forgetLongMissing();
    expect((await readFile(held)).length).toBe(TINY_PNG.length);
    // A drive that is not there now: its records are not forgotten.
    const offline = new AssetLibrary({
      folder: () => path.join(root, 'no-such-drive'),
      inUse: async () => [],
      now: () => now,
    });
    await offline.forgetLongMissing();
    expect(await names()).toHaveProperty(sha256);
  });
});
