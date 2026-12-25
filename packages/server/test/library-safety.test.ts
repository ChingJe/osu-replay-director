import { existsSync } from 'node:fs';
import { mkdir, open, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { moveFolder } from '../../../test-support/move-folder.ts';
import {
  deadProcessId,
  importBytes,
  isCaseSensitiveDir,
  listTree,
  sampleOsuFile,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  outcome,
  removeTempRoot,
  workDirName,
} from './helpers.ts';

let tempRoot: string;
let dataDir: string;
let scratch: string;

beforeEach(async () => {
  tempRoot = await makeTempRoot();
  dataDir = path.join(tempRoot, 'data');
  scratch = path.join(dataDir, '.ord-import-tmp');
});

afterEach(async () => {
  await removeTempRoot(tempRoot);
});

const setArchive = (version: string): Buffer =>
  makeZip([{ name: 'map.osu', data: sampleOsuFile({ version }) }]);

describe('ids that differ only in case', () => {
  it('replace each other, keeping the newest spelling, on every file system', async () => {
    const { library } = await openTestLibrary(dataDir);
    expect(outcome(await importBytes(library, tempRoot, 'Song.osz', setArchive('Old')))).toEqual({
      ok: true,
      type: 'beatmapset',
      id: 'imported:Song',
    });
    expect(outcome(await importBytes(library, tempRoot, 'song.osz', setArchive('New')))).toEqual({
      ok: true,
      type: 'beatmapset',
      id: 'imported:song',
    });
    await importBytes(library, tempRoot, 'Skin.osk', makeZip([{ name: 'old.png', data: 'x' }]));
    await importBytes(library, tempRoot, 'SKIN.osk', makeZip([{ name: 'new.png', data: 'y' }]));

    expect(await readdir(path.join(dataDir, 'songs'))).toEqual(['song']);
    expect(await readdir(path.join(dataDir, 'skins'))).toEqual(['SKIN']);
    const sets = await library.listBeatmapSets();
    expect(sets.map((set) => [set.id, set.difficulties[0]!.version])).toEqual([
      ['imported:song', 'New'],
    ]);
    expect((await library.listSkins()).map((skin) => skin.id)).toEqual(['imported:SKIN']);
    // Lookups ignore case and report the stored spelling.
    expect((await library.beatmapSetManifest('imported:SONG')).id).toBe('imported:song');
    expect((await library.skinManifest('imported:skin')).id).toBe('imported:SKIN');
    expect({ ...(await library.skinManifest('imported:skin')).files }).toEqual({
      'new.png': 'new.png',
    });
    expect(await readdir(scratch)).toEqual([]);
  });

  it('survive a restart as one entry', async () => {
    const first = await openTestLibrary(dataDir);
    await importBytes(first.library, tempRoot, 'Song.osz', setArchive('Old'));
    await importBytes(first.library, tempRoot, 'SONG.osz', setArchive('New'));
    const { library, logs } = await openTestLibrary(dataDir);
    expect((await library.listBeatmapSets()).map((set) => set.id)).toEqual(['imported:SONG']);
    expect(logs).toEqual([]);
  });

  it('load only the first folder in sort order when the disk has several spellings', async (context) => {
    if (!(await isCaseSensitiveDir(tempRoot))) {
      context.skip('needs a case-sensitive file system');
    }
    await openTestLibrary(dataDir);
    for (const [name, version] of [
      ['song', 'Lower'],
      ['Song', 'Upper'],
    ] as const) {
      await mkdir(path.join(dataDir, 'songs', name));
      await writeFile(path.join(dataDir, 'songs', name, 'map.osu'), sampleOsuFile({ version }));
      await mkdir(path.join(dataDir, 'skins', name));
    }
    const { library, logs } = await openTestLibrary(dataDir);
    const sets = await library.listBeatmapSets();
    expect(sets.map((set) => [set.id, set.difficulties[0]!.version])).toEqual([
      ['imported:Song', 'Upper'],
    ]);
    expect((await library.listSkins()).map((skin) => skin.id)).toEqual(['imported:Song']);
    expect(logs.map((log) => log.message)).toEqual([
      'Beatmap set "song" could not be read and was left out.',
      'Skin "song" could not be read and was left out.',
    ]);

    // Importing either spelling replaces both folders.
    await importBytes(library, tempRoot, 'SONG.osz', setArchive('Newest'));
    expect(await readdir(path.join(dataDir, 'songs'))).toEqual(['SONG']);
  });
});

describe('the import scratch folder', () => {
  it('is application-specific and never touches data it did not create', async () => {
    // ORD_DATA_DIR may point at a folder holding other data, including a "tmp".
    await mkdir(path.join(dataDir, 'tmp'), { recursive: true });
    await writeFile(path.join(dataDir, 'tmp', 'precious.txt'), 'keep me');
    await mkdir(scratch, { recursive: true });
    await writeFile(path.join(scratch, 'notes.txt'), 'not ours');
    await mkdir(path.join(scratch, 'ord-import-other'));

    const { library } = await openTestLibrary(dataDir);
    await importBytes(library, tempRoot, 'set.osz', setArchive('Easy'));
    await openTestLibrary(dataDir);

    expect(await listTree(path.join(dataDir, 'tmp'))).toEqual(['precious.txt']);
    expect((await readdir(scratch)).sort()).toEqual(['notes.txt', 'ord-import-other']);
  });

  it('keeps the work of a running import and recovers that of a crashed one', async () => {
    const { library } = await openTestLibrary(dataDir);
    await importBytes(library, tempRoot, 'kept.osz', setArchive('Kept'));

    // A crashed import that had parked "kept" and never put a replacement in place.
    const crashed = path.join(scratch, workDirName(await deadProcessId()));
    await mkdir(path.join(crashed, 'previous', 'songs'), { recursive: true });
    await moveFolder(
      path.join(dataDir, 'songs', 'kept'),
      path.join(crashed, 'previous', 'songs', 'kept'),
    );
    // An import in progress in a live process (this one, standing in for another instance).
    const running = path.join(scratch, workDirName(process.pid));
    await mkdir(path.join(running, 'content'), { recursive: true });
    await writeFile(path.join(running, 'content', 'partial.osu'), 'in progress');

    const { library: reopened } = await openTestLibrary(dataDir);
    expect((await reopened.listBeatmapSets()).map((set) => set.id)).toEqual(['imported:kept']);
    expect(existsSync(crashed)).toBe(false);
    expect(await listTree(running)).toEqual(['content', 'content/partial.osu']);
  });
});

describe('replacing an entry whose files are open', () => {
  // Windows refuses to move a folder while a file in it is open; elsewhere
  // that is allowed and the import simply succeeds.
  it.runIf(process.platform === 'win32')('reports IN_USE and keeps the old data', async () => {
    const { library } = await openTestLibrary(dataDir);
    await importBytes(library, tempRoot, 'set.osz', setArchive('Old'));
    const handle = await open(path.join(dataDir, 'songs', 'set', 'map.osu'), 'r');
    try {
      const result = await importBytes(library, tempRoot, 'set.osz', setArchive('New'));
      expect(outcome(result)).toEqual({ ok: false, code: 'IN_USE' });
    } finally {
      await handle.close();
    }
    let versions = (await library.listBeatmapSets()).map((set) => set.difficulties[0]!.version);
    expect(versions).toEqual(['Old']);
    expect(await readdir(scratch)).toEqual([]);

    expect(outcome(await importBytes(library, tempRoot, 'set.osz', setArchive('New')))).toEqual({
      ok: true,
      type: 'beatmapset',
      id: 'imported:set',
    });
    versions = (await library.listBeatmapSets()).map((set) => set.difficulties[0]!.version);
    expect(versions).toEqual(['New']);
  });
});

describe('change notifications', () => {
  it('fire after each successful import only', async () => {
    let changes = 0;
    const { library } = await openTestLibrary(dataDir, { onChange: () => (changes += 1) });
    await importBytes(library, tempRoot, 'a.osz', setArchive('Easy'));
    await importBytes(library, tempRoot, 'b.osk', makeZip([{ name: 'cursor.png', data: 'x' }]));
    expect(changes).toBe(2);
    await importBytes(library, tempRoot, 'broken.osz', Buffer.from('not a zip'));
    await library.importPaths(['relative.osz']);
    expect(changes).toBe(2);
  });
});

describe('import paths', () => {
  it('rejects network and device paths without touching them', async () => {
    const { library } = await openTestLibrary(dataDir);
    const results = await library.importPaths([
      '\\\\203.0.113.1\\share\\song.osz',
      '\\\\?\\UNC\\203.0.113.1\\share\\song.osz',
      '\\\\.\\C:\\song.osz',
      'relative/song.osz',
    ]);
    expect(results.map(outcome)).toEqual(results.map(() => ({ ok: false, code: 'BAD_REQUEST' })));
  });
});

describe('built-in skins', () => {
  it.skipIf(process.platform === 'win32')(
    'leave out folders whose names are not portable',
    async () => {
      const builtinSkins = path.join(tempRoot, 'builtin');
      for (const name of ['clean', 'NUL', 'trailing.']) {
        await mkdir(path.join(builtinSkins, name), { recursive: true });
        await writeFile(path.join(builtinSkins, name, 'skin.ini'), '[General]\n');
      }
      const { library } = await openTestLibrary(dataDir, { builtinSkins });
      expect((await library.listSkins()).map((skin) => skin.id)).toEqual(['builtin:clean']);
    },
  );
});
