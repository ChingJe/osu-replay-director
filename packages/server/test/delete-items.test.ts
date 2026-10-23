import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { osrFile } from '../../../test-support/osr.ts';
import type { LibraryService } from '../src/index.ts';
import { OrdError } from '../src/errors.ts';
import { replayIdOf } from '../src/library/replays.ts';
import {
  importBytes,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';

let root: string;
let dataDir: string;
let trashDir: string;
let trashed: string[];

/** Moves into a folder of the test instead of the system's trash. */
async function trash(item: string): Promise<void> {
  await mkdir(trashDir, { recursive: true });
  await rename(item, path.join(trashDir, `${trashed.length}-${path.basename(item)}`));
  trashed.push(path.relative(dataDir, item).split(path.sep).join('/'));
}

const SET_TEXT = sampleOsuFile({ version: 'Hard' });
const setArchive = () =>
  makeZip([
    { name: 'hard.osu', data: SET_TEXT },
    { name: 'audio.mp3', data: 'audio' },
  ]);
const skinArchive = () => makeZip([{ name: 'skin.ini', data: '[General]\nName: Mine\n' }]);

/** A library with a set, a skin and two replays (one of them of the set). */
async function filled(): Promise<{ library: LibraryService; replayIds: string[] }> {
  const { library } = await openTestLibrary(dataDir);
  await importBytes(library, root, 'My Set.osz', setArchive());
  const md5 = (await library.listBeatmapSets())[0]!.difficulties[0]!.md5;
  await importBytes(library, root, 'Skin.osk', skinArchive());
  const replays = [
    osrFile({ beatmapMd5: md5, timestamp: Date.UTC(2026, 0, 1) }),
    osrFile({ beatmapMd5: 'f'.repeat(32), timestamp: Date.UTC(2026, 0, 2) }),
  ];
  for (const [i, bytes] of replays.entries()) {
    await importBytes(library, root, `play${i}.osr`, bytes);
  }
  return { library, replayIds: replays.map((bytes) => replayIdOf(bytes)) };
}

beforeEach(async () => {
  root = await makeTempRoot();
  dataDir = path.join(root, 'data');
  trashDir = path.join(root, 'trash');
  trashed = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('deleteItems', () => {
  it('moves the items to the trash and forgets them; a deleted set’s replays stay', async () => {
    const { library, replayIds } = await filled();
    const results = await library.deleteItems(
      [
        { kind: 'songs', id: 'imported:my set' },
        { kind: 'skins', id: 'imported:Skin' },
        { kind: 'replays', id: `imported:${replayIds[1]}` },
      ],
      trash,
    );
    expect(results).toEqual([
      { kind: 'songs', id: 'imported:my set', ok: true },
      { kind: 'skins', id: 'imported:Skin', ok: true },
      { kind: 'replays', id: `imported:${replayIds[1]}`, ok: true },
    ]);
    expect(trashed).toEqual(['songs/My Set', 'skins/Skin', `replays/${replayIds[1]}.osr`]);
    expect(await library.listBeatmapSets()).toEqual([]);
    expect((await library.listSkins()).map((skin) => skin.id)).toEqual([]);
    // The set's replay is kept, without its beatmap.
    expect((await library.listReplays()).map((replay) => replay.id)).toEqual([
      `imported:${replayIds[0]}`,
    ]);
    const index = JSON.parse(await readFile(path.join(dataDir, 'replays', 'index.json'), 'utf8'));
    expect(index.replays.map((replay: { id: string }) => replay.id)).toEqual([replayIds[0]]);
    // As it is after a restart.
    const { library: reopened } = await openTestLibrary(dataDir);
    expect(await reopened.listBeatmapSets()).toEqual([]);
    expect((await reopened.listReplays()).map((replay) => replay.id)).toEqual([
      `imported:${replayIds[0]}`,
    ]);
  });

  it('keeps the lists, and makes no folder, when the library folder is gone on reading again', async () => {
    await filled();
    const { library: watched, logs } = await openTestLibrary(dataDir);
    const sets = await watched.listBeatmapSets();
    const replays = await watched.listReplays();
    expect(sets).toHaveLength(1);
    // As when the drive it is on is removed.
    await rename(dataDir, path.join(root, 'unplugged'));
    expect(await watched.rereadImported()).toEqual([]);
    expect(existsSync(dataDir)).toBe(false);
    expect(await watched.listBeatmapSets()).toEqual(sets);
    expect(await watched.listReplays()).toEqual(replays);
    expect(logs.map((log) => log.message)).toContain(
      'The library folder is missing, so it was not read again.',
    );
  });

  it('lists items put back from the trash, and drops items removed from outside, when read again', async () => {
    const { library, replayIds } = await filled();
    const setsBefore = await library.listBeatmapSets();
    const skinsBefore = await library.listSkins();
    const replaysBefore = await library.listReplays();
    await library.deleteItems(
      [
        { kind: 'songs', id: 'imported:My Set' },
        { kind: 'skins', id: 'imported:Skin' },
        { kind: 'replays', id: `imported:${replayIds[1]}` },
      ],
      trash,
    );
    expect(await library.rereadImported()).toEqual([]);

    // Restored from the trash: moved back into place, each with what it had.
    for (const [index, item] of trashed.entries()) {
      await rename(
        path.join(trashDir, `${index}-${path.basename(item)}`),
        path.join(dataDir, ...item.split('/')),
      );
    }
    expect(await library.rereadImported()).toEqual(['songs', 'skins', 'replays']);
    expect(await library.listBeatmapSets()).toEqual(setsBefore);
    expect(await library.listSkins()).toEqual(skinsBefore);
    // A replay's name and download mark are kept in the replays' index, which no longer lists it:
    // the restored one is named after its file.
    expect(await library.listReplays()).toEqual(
      replaysBefore.map((replay) =>
        replay.id === `imported:${replayIds[1]}`
          ? { ...replay, fileName: `${replayIds[1]}.osr` }
          : replay,
      ),
    );

    // Removed from outside the application: no longer listed.
    await rename(path.join(dataDir, 'skins', 'Skin'), path.join(root, 'Skin elsewhere'));
    expect(await library.rereadImported()).toEqual(['skins']);
    expect((await library.listSkins()).map((skin) => skin.id)).toEqual([]);
    expect(await library.listBeatmapSets()).toEqual(setsBefore);
  });

  it('refuses the osu! folders’ items and built-in skins, and what is not there', async () => {
    const { library, replayIds } = await filled();
    const results = await library.deleteItems(
      [
        { kind: 'songs', id: 'stable:1 Artist - Title' },
        { kind: 'replays', id: `lazer:${replayIds[0]}` },
        { kind: 'skins', id: 'builtin:default' },
        // The kind does not match the item.
        { kind: 'skins', id: 'imported:My Set' },
        { kind: 'songs', id: 'imported:missing' },
        { kind: 'replays', id: 'imported:0123' },
        { kind: 'songs', id: 'nonsense' },
      ],
      trash,
    );
    expect(results.map((result) => (result.ok ? 'ok' : result.error.code))).toEqual([
      'READ_ONLY',
      'READ_ONLY',
      'READ_ONLY',
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
    ]);
    expect(trashed).toEqual([]);
    expect(await library.listBeatmapSets()).toHaveLength(1);
  });

  it('reports a locked file as IN_USE and keeps the item; the others are deleted', async () => {
    const { library, replayIds } = await filled();
    const lockedTrash = async (item: string): Promise<void> => {
      if (item.endsWith('My Set')) {
        throw new Error(
          'The process cannot access the file because it is being used by another process.',
        );
      }
      if (item.endsWith('Skin')) throw new Error('Something else');
      await trash(item);
    };
    const results = await library.deleteItems(
      [
        { kind: 'songs', id: 'imported:My Set' },
        { kind: 'skins', id: 'imported:Skin' },
        { kind: 'replays', id: `imported:${replayIds[0]}` },
      ],
      lockedTrash,
    );
    expect(results.map((result) => (result.ok ? 'ok' : result.error.code))).toEqual([
      'IN_USE',
      'INTERNAL',
      'ok',
    ]);
    expect(await library.listBeatmapSets()).toHaveLength(1);
    expect(existsSync(path.join(dataDir, 'songs', 'My Set'))).toBe(true);
    expect((await library.listSkins()).map((skin) => skin.id)).toEqual(['imported:Skin']);
    expect(await library.listReplays()).toHaveLength(1);
  });
});

describe('itemPath', () => {
  it('gives the folder or file of imported items, and refuses lazer and built-in ones', async () => {
    const { library, replayIds } = await filled();
    expect(await library.itemPath({ kind: 'songs', id: 'imported:my set' })).toBe(
      path.join(dataDir, 'songs', 'My Set'),
    );
    expect(await library.itemPath({ kind: 'skins', id: 'imported:Skin' })).toBe(
      path.join(dataDir, 'skins', 'Skin'),
    );
    expect(await library.itemPath({ kind: 'replays', id: `imported:${replayIds[0]}` })).toBe(
      path.join(dataDir, 'replays', `${replayIds[0]}.osr`),
    );
    const code = (promise: Promise<unknown>) =>
      promise.then(
        () => 'ok',
        (error: unknown) => (error instanceof OrdError ? error.code : 'other'),
      );
    expect(await code(library.itemPath({ kind: 'songs', id: 'lazer:abc' }))).toBe('BAD_REQUEST');
    expect(await code(library.itemPath({ kind: 'skins', id: 'builtin:default' }))).toBe(
      'BAD_REQUEST',
    );
    expect(await code(library.itemPath({ kind: 'skins', id: 'imported:My Set' }))).toBe(
      'NOT_FOUND',
    );
    // Without local installations, their items are not found.
    expect(await code(library.itemPath({ kind: 'songs', id: 'stable:x' }))).toBe('NOT_FOUND');
    expect(await readdir(dataDir)).toContain('songs');
  });
});
