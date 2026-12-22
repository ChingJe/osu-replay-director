import { mkdir, readFile, readdir, rename, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImportDone } from '@ord/core';
import { makeMp4 } from '../../../test-support/videos.ts';
import type { AppServices } from '../src/app-services.ts';
import { discard, makeTempRoot, removeTempRoot } from './helpers.ts';
import { LibraryRig } from './library-rig.ts';

const SENTENCE =
  'The list of media files was made by a newer version of osu-replay-director. Update the app to open it.';
const byNewer = { code: 'NEWER_VERSION', message: SENTENCE };
const LINK = `link-${'a'.repeat(32)}`;
const DAY_MS = 86_400_000;

let root: string;
let rig: LibraryRig;
let services: AppServices | undefined;

beforeEach(async () => {
  root = await makeTempRoot();
  rig = new LibraryRig(root);
  await mkdir(assetFolder(), { recursive: true });
});
afterEach(async () => {
  await services?.close();
  services = undefined;
  vi.unstubAllEnvs();
  await removeTempRoot(root);
});

const assetFolder = (): string => path.join(rig.defaultDir, 'assets');
const registry = (): string => path.join(assetFolder(), 'media.json');
const registryOf = (version: object, more: object = {}): string =>
  JSON.stringify({ format: 'osu-replay-director/media', ...version, ...more });

async function start(): Promise<AppServices> {
  await services?.close();
  services = await rig.start();
  return services;
}

/** A file of the library that nothing uses and that is old enough to be offered for removal. */
async function oldAsset(sha256: string, type = 'mp4'): Promise<string> {
  const file = path.join(assetFolder(), `${sha256}.${type}`);
  await writeFile(file, 'x');
  const old = new Date(Date.now() - 90 * DAY_MS);
  await utimes(file, old, old);
  return file;
}

async function video(size = 3000): Promise<string> {
  const file = path.join(root, `take ${size}.mp4`);
  await writeFile(file, makeMp4({ samples: [{ size, duration: 40, key: true }] }));
  const old = new Date(Date.now() - 60_000);
  await utimes(file, old, old);
  return file;
}

async function importOf(file: string, store: 'copy' | 'link'): Promise<ImportDone> {
  const jobId = services!.imports.start({
    file,
    store,
    quality: 'balanced',
    size: 'full',
    sounds: { tracks: [], mix: false },
  });
  await services!.imports.idle();
  const ended = rig.events.find(
    ([event, done]) => event === 'media.importDone' && (done as ImportDone).jobId === jobId,
  );
  return ended![1] as ImportDone;
}

describe('the list of media files a newer version wrote', () => {
  it('stays as it is whatever is imported, linked, relinked or removed', async () => {
    const copy = 'c'.repeat(64);
    const unused = 'd'.repeat(64);
    const newer = registryOf({ version: 2 }, { linked: [{ key: LINK, copies: [copy] }] });
    await writeFile(registry(), newer);
    const copyFile = await oldAsset(copy);
    const unusedFile = await oldAsset(unused);
    const names = { [unused]: 'old.mp4', ['e'.repeat(64)]: 'gone.mp4' };
    await writeFile(path.join(assetFolder(), 'names.json'), JSON.stringify(names));
    const file = await video();
    for (let run = 0; run < 2; run++) {
      const { assets, mediaFiles } = await start();
      const trash = vi.fn(async () => {});
      for (const store of ['copy', 'link'] as const) {
        expect((await importOf(file, store)).error).toEqual(byNewer);
      }
      expect(await mediaFiles.status([LINK])).toMatchObject([{ state: 'offline', note: SENTENCE }]);
      await expect(mediaFiles.relink(LINK, file)).rejects.toMatchObject(byNewer);
      await expect(mediaFiles.acceptChange(LINK)).rejects.toMatchObject(byNewer);
      await expect(mediaFiles.copyableOriginal(LINK)).rejects.toMatchObject(byNewer);
      await expect(mediaFiles.removeLink(LINK, trash)).rejects.toMatchObject(byNewer);
      await expect(assets.removeLink(LINK, trash)).rejects.toMatchObject(byNewer);
      expect(trash).not.toHaveBeenCalled();
      await assets.forgetLongMissing();
      // Any of them may be a link's copy, which this version cannot tell.
      const { files, kept } = await assets.unusedFiles([]);
      expect(files.map((asset) => asset.sha256)).toEqual([]);
      const note = `${SENTENCE} Any file may be in use.`;
      expect(kept).toMatchObject([{ note }, { note }]);
      expect(await services!.assetUsage([copy], false)).toMatchObject([{ note }]);
      expect((await assets.removeUnused([], discard)).removed).toBe(0);
    }
    expect(await readFile(copyFile, 'utf8')).toBe('x');
    expect(await readFile(unusedFile, 'utf8')).toBe('x');
    expect(await readFile(registry(), 'utf8')).toBe(newer);
    expect((await readdir(assetFolder())).sort()).toEqual([
      `${copy}.mp4`,
      `${unused}.mp4`,
      'media.json',
      'names.json',
    ]);
    expect(await readFile(path.join(assetFolder(), 'names.json'), 'utf8')).toContain('gone.mp4');
  });

  it('is used again once a list of this version is in its place', async () => {
    await writeFile(registry(), registryOf({ version: 2 }));
    await start();
    const file = await video();
    expect((await importOf(file, 'link')).error).toEqual(byNewer);
    await rm(registry());
    expect(await importOf(file, 'link')).toMatchObject({ error: null });
  });
});

it('tells why the use of a file is not known while the list is damaged, and after it was set aside', async () => {
  const copy = 'c'.repeat(64);
  await writeFile(
    registry(),
    registryOf({ version: 1 }, { links: { [LINK]: { copy } } }).slice(0, -1),
  );
  await oldAsset(copy);
  await start();
  const usage = (): Promise<unknown> => services!.assetUsage([copy], false);
  const uses = { note: expect.stringContaining('media.json') as string };
  expect(await usage()).toMatchObject([uses]);
  expect(await importOf(await video(), 'link')).toMatchObject({ error: null });
  expect(await usage()).toMatchObject([uses]);
  expect((await services!.assets.removeUnused([], discard)).removed).toBe(0);
});

it.each([
  ['with one link that is not whole', { files: {}, links: { [LINK]: null } }],
  ['cut short', null],
])(
  'a list %s stops the clean-up until it is moved away as the note says, and after a restart too',
  async (_name, parts) => {
    const text = registryOf({ version: 1 }, parts ?? {});
    await writeFile(registry(), parts === null ? text.slice(0, -1) : text);
    const [first, second] = ['c'.repeat(64), 'd'.repeat(64)];
    await oldAsset(first);
    const { assets } = await start();
    expect((await assets.unusedFiles([])).kept).toMatchObject([
      { note: expect.stringContaining('move it from the assets folder') as string },
    ]);
    expect(await assets.removeUnused([], discard)).toMatchObject({ removed: 0 });

    await rename(registry(), path.join(assetFolder(), '..', 'media.json'));
    expect(await assets.removeUnused([], discard)).toMatchObject({ removed: 1 });
    const file = await video();
    expect(await importOf(file, 'copy')).toMatchObject({ error: null });
    expect(await importOf(file, 'link')).toMatchObject({ error: null });

    await oldAsset(second);
    const again = (await start()).assets;
    expect((await again.list()).filter((asset) => asset.linked)).toHaveLength(1);
    expect(await again.removeUnused([], discard)).toMatchObject({ removed: 1 });
  },
);

it.each([
  ['no version', {}],
  ['a version that is not whole', { version: 1.5 }],
  ['a version in words', { version: '2' }],
  ['version 0', { version: 0 }],
  ['a version below 0', { version: -1 }],
])(
  'a list of media files with %s is damaged, not newer: it is set aside',
  async (_name, version) => {
    const text = registryOf(version);
    await writeFile(registry(), text);
    await start();
    expect(await importOf(await video(), 'link')).toMatchObject({ error: null });
    const aside = (await readdir(assetFolder())).filter((name) => name.startsWith('media.json.'));
    expect(aside).toHaveLength(1);
    expect(await readFile(path.join(assetFolder(), aside[0]!), 'utf8')).toBe(text);
    expect(JSON.parse(await readFile(registry(), 'utf8'))).toMatchObject({ version: 1 });
  },
);
