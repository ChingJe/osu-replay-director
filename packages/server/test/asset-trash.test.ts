import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { solidPng } from '../../../test-support/images.ts';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { OrdError } from '../src/errors.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';
import { nextTurn } from '../../../test-support/timing.ts';

let root: string;
let folder: string;
let trashed: string;
let reading: string[];

/** A trash that moves into a folder of the test's own: nothing of the machine's trash is touched. */
async function trash(item: string): Promise<void> {
  await mkdir(trashed, { recursive: true });
  await rename(item, path.join(trashed, path.basename(item)));
}

function library(): AssetLibrary {
  return new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    reading: () => reading,
    now: () => Date.now() + 60 * 60 * 1000,
  });
}

async function addPicture(assets: AssetLibrary): Promise<string> {
  const file = path.join(root, 'logo.png');
  await writeFile(file, TINY_PNG);
  return (await assets.addFile(file, ['png'])).sha256;
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  trashed = path.join(root, 'trash');
  reading = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

function gate(): { wait: Promise<void>; release: () => void } {
  let release = (): void => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

describe('AssetLibrary.trash', () => {
  it('moves the file to the trash, and the library no longer lists it', async () => {
    const assets = library();
    const sha256 = await addPicture(assets);
    await assets.trash(sha256, trash);
    expect(await readdir(trashed)).toEqual([`${TINY_PNG_SHA256}.png`]);
    expect(await readFile(path.join(trashed, `${TINY_PNG_SHA256}.png`))).toEqual(
      Buffer.from(TINY_PNG),
    );
    expect(await assets.list()).toEqual([]);
  });

  it('trashes only the file asked for', async () => {
    const assets = library();
    const first = await addPicture(assets);
    const png = path.join(root, 'second.png');
    // Another valid PNG: a different pixel colour.
    await writeFile(png, solidPng(2, 2, [1, 2, 3, 255]));
    const second = (await assets.addFile(png, ['png'])).sha256;
    await assets.trash(first, trash);
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([second]);
  });

  it('is told NOT_FOUND for a file the folder does not have', async () => {
    const assets = library();
    await expect(assets.trash('a'.repeat(64), trash)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await readdir(trashed).catch(() => [])).toEqual([]);
  });

  it('refuses a file a running export reads, leaving it where it is', async () => {
    const assets = library();
    const sha256 = await addPicture(assets);
    reading = [sha256];
    await expect(assets.trash(sha256, trash)).rejects.toMatchObject({ code: 'IN_USE' });
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([sha256]);
    // Once the export has ended it goes.
    reading = [];
    await assets.trash(sha256, trash);
    expect(await assets.list()).toEqual([]);
  });

  it('is told IN_USE when the system cannot move a file another program holds open', async () => {
    const assets = library();
    const sha256 = await addPicture(assets);
    const busy = async (): Promise<void> => {
      throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    };
    await expect(assets.trash(sha256, busy)).rejects.toMatchObject({ code: 'IN_USE' });
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([sha256]);
  });

  it('passes on any other failure of the trash, the file staying', async () => {
    const assets = library();
    const sha256 = await addPicture(assets);
    const broken = async (): Promise<void> => {
      throw new Error('no trash here');
    };
    const failure = await assets.trash(sha256, broken).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(OrdError);
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([sha256]);
  });

  it('finds the file again, with its name, when it is put back', async () => {
    const assets = library();
    const sha256 = await addPicture(assets);
    await assets.trash(sha256, trash);
    await rename(path.join(trashed, `${sha256}.png`), path.join(folder, `${sha256}.png`));
    expect(await assets.list()).toMatchObject([{ sha256, name: 'logo.png' }]);
  });

  it('waits for an addition that is under way', async () => {
    const assets = library();
    const sha256 = await addPicture(assets);
    const order: string[] = [];
    const added = gate();
    const slow = assets.exclusive(async () => {
      await added.wait;
      order.push('addition');
    });
    const trashing = assets.trash(sha256, async (item) => {
      order.push('trash');
      await trash(item);
    });
    // The trashing is asked for while the addition still runs.
    await nextTurn();
    added.release();
    await Promise.all([slow, trashing]);
    expect(order).toEqual(['addition', 'trash']);
  });
});
