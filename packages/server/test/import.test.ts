import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LibraryService } from '../src/index.ts';
import {
  crashedWorkDirName,
  importBytes,
  listTree,
  sampleOsuFile,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  outcome,
  removeTempRoot,
} from './helpers.ts';
import type { TestLibrary } from './helpers.ts';
import type { ImportLimits } from '../src/model/limits.ts';

let tempRoot: string;
let dataDir: string;
let current: TestLibrary;

async function open(limits: Partial<ImportLimits> = {}): Promise<LibraryService> {
  current = await openTestLibrary(dataDir, { limits });
  return current.library;
}

function importFile(
  library: LibraryService,
  fileName: string,
  content: Uint8Array,
): Promise<unknown> {
  return importBytes(library, tempRoot, fileName, content).then(outcome);
}

/** Asserts that the library folder holds nothing but its empty top-level folders. */
async function expectNoStoredData(): Promise<void> {
  expect(await listTree(dataDir)).toEqual(['.ord-import-tmp', 'replays', 'skins', 'songs']);
}

beforeEach(async () => {
  tempRoot = await makeTempRoot();
  dataDir = path.join(tempRoot, 'data');
});

afterEach(async () => {
  await removeTempRoot(tempRoot);
});

const simpleSet = (version = 'Easy', extra: { name: string; data: string }[] = []): Buffer =>
  makeZip([
    { name: `Artist - Song (Mapper) [${version}].osu`, data: sampleOsuFile({ version }) },
    { name: 'audio.mp3', data: 'not really audio' },
    ...extra,
  ]);

describe('import with synthetic archives', () => {
  it('imports a beatmap set and a skin without skin.ini', async () => {
    const library = await open();

    expect(await importFile(library, 'My Set.osz', simpleSet())).toEqual({
      ok: true,
      type: 'beatmapset',
      id: 'imported:My Set',
    });
    const sets = await library.listBeatmapSets();
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({
      id: 'imported:My Set',
      title: 'Test Song',
      artist: 'Test Artist',
      creator: 'Test Mapper',
    });
    expect(sets[0]!.difficulties).toEqual([
      {
        filename: 'Artist - Song (Mapper) [Easy].osu',
        version: 'Easy',
        title: 'Test Song',
        artist: 'Test Artist',
        creator: 'Test Mapper',
        cs: 3.5,
        ar: 7,
        od: 6,
        hp: 4,
        lengthMs: 4000,
        objectCount: 4,
        audio: 'audio.mp3',
        previewTime: -1,
        // The .osu names bg.jpg, but the archive has no such file.
        background: null,
        md5: expect.stringMatching(/^[0-9a-f]{32}$/),
        bpm: 120,
        starRating: null,
      },
    ]);
    // When it was imported.
    expect(Math.abs(sets[0]!.dateAdded! - Date.now())).toBeLessThan(60_000);

    const skin = await importFile(
      library,
      'Plain Skin.osk',
      makeZip([
        { name: 'HitCircle.png', data: 'png' },
        { name: 'Fonts\\Score-0.png', data: 'png' },
      ]),
    );
    expect(skin).toEqual({ ok: true, type: 'skin', id: 'imported:Plain Skin' });
    expect(await library.listSkins()).toEqual([
      { id: 'imported:Plain Skin', name: 'Plain Skin', author: '', builtin: false },
    ]);

    const manifest = await library.skinManifest('imported:Plain Skin');
    expect({ ...manifest.files }).toEqual({
      'hitcircle.png': 'HitCircle.png',
      'fonts/score-0.png': 'Fonts/Score-0.png',
    });
    // Without skin.ini, osu! stable's defaults for the latest skin version apply.
    expect(manifest.ini.general.version).toBe(2.7);
    expect(manifest.ini.fonts.hitCirclePrefix).toBe('default');
  });

  it('reads name and author from skin.ini, matched case-insensitively', async () => {
    const library = await open();
    await importFile(
      library,
      'a.osk',
      makeZip([{ name: 'SKIN.INI', data: '[General]\nName: Other\n' }]),
    );
    await importFile(
      library,
      'b.osk',
      makeZip([{ name: 'skin.ini', data: '[General]\nName: Named\nAuthor: x\n' }]),
    );
    expect(await library.listSkins()).toEqual([
      { id: 'imported:b', name: 'Named', author: 'x', builtin: false },
      { id: 'imported:a', name: 'Other', author: '', builtin: false },
    ]);
  });

  it('imports several paths in order, one result each, and keeps going after a failure', async () => {
    const library = await open();
    const dir = path.join(tempRoot, 'many');
    await mkdir(dir);
    await writeFile(path.join(dir, 'one.osz'), simpleSet('One'));
    await writeFile(path.join(dir, 'bad.osz'), 'not a zip');
    await writeFile(path.join(dir, 'skin.osk'), makeZip([{ name: 'cursor.png', data: 'png' }]));
    const paths = ['one.osz', 'bad.osz', 'missing.osz', 'skin.osk'].map((name) =>
      path.join(dir, name),
    );

    const results = await library.importPaths(paths);
    expect(results.map((result) => result.path)).toEqual(paths);
    expect(results.map(outcome)).toEqual([
      { ok: true, type: 'beatmapset', id: 'imported:one' },
      { ok: false, code: 'INVALID_ARCHIVE' },
      { ok: false, code: 'NOT_FOUND' },
      { ok: true, type: 'skin', id: 'imported:skin' },
    ]);
    for (const result of results) {
      if (!result.ok) expect(result.error.message).not.toContain(tempRoot);
    }
  });

  it('only lists osu!standard difficulties, keeps the storyboard and skips non-essential files', async () => {
    const library = await open();
    const result = await importFile(
      library,
      'mixed.osz',
      makeZip([
        { name: 'std.osu', data: sampleOsuFile({ version: 'Std' }) },
        { name: 'mania.osu', data: sampleOsuFile({ version: 'Mania', mode: 3 }) },
        { name: 'taiko.osu', data: sampleOsuFile({ version: 'Taiko', mode: 1 }) },
        { name: 'broken.osu', data: 'this is not a beatmap' },
        { name: 'story.osb', data: '[Events]' },
        { name: 'video.MP4', data: 'video' },
        { name: 'layers.psd', data: 'psd' },
        { name: 'thumbs.db', data: 'db' },
        { name: 'meta.json', data: '{"metaVersion":1,"title":"planted"}' },
        { name: 'sub/lazer.json', data: '{}' },
        { name: 'sb/sprite.png', data: 'png' },
      ]),
    );
    expect(result).toMatchObject({ ok: true });

    const sets = await library.listBeatmapSets();
    expect(sets[0]!.difficulties.map((entry) => entry.version)).toEqual(['Std']);
    expect(await listTree(path.join(dataDir, 'songs', 'mixed'))).toEqual([
      'broken.osu',
      'mania.osu',
      'meta.json',
      'sb',
      'sb/sprite.png',
      'std.osu',
      'story.osb',
      'taiko.osu',
    ]);
    expect(
      JSON.parse(await readFile(path.join(dataDir, 'songs', 'mixed', 'meta.json'), 'utf-8')).title,
    ).toBe('Test Song');
  });

  it('replaces the whole set when the same name is imported again', async () => {
    const library = await open();
    await importFile(library, 'same.osz', simpleSet('Old', [{ name: 'old-only.wav', data: 'x' }]));
    const again = await importFile(
      library,
      'same.osz',
      simpleSet('New', [{ name: 'new-only.wav', data: 'y' }]),
    );
    expect(again).toEqual({ ok: true, type: 'beatmapset', id: 'imported:same' });

    const sets = await library.listBeatmapSets();
    expect(sets).toHaveLength(1);
    expect(sets[0]!.difficulties.map((entry) => entry.version)).toEqual(['New']);
    expect(await listTree(path.join(dataDir, 'songs', 'same'))).toEqual([
      'Artist - Song (Mapper) [New].osu',
      'audio.mp3',
      'meta.json',
      'new-only.wav',
    ]);
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);

    // Same for skins.
    await importFile(library, 's.osk', makeZip([{ name: 'old.png', data: 'x' }]));
    await importFile(library, 's.osk', makeZip([{ name: 'new.png', data: 'y' }]));
    expect(await listTree(path.join(dataDir, 'skins', 's'))).toEqual(['new.png']);
    expect({ ...(await library.skinManifest('imported:s')).files }).toEqual({
      'new.png': 'new.png',
    });
  });

  it.each([
    ['parent traversal', '../evil.txt'],
    ['nested traversal', 'a/b/../../../evil.txt'],
    ['backslash traversal', '..\\evil.txt'],
    ['absolute path', '/tmp/ord-evil.txt'],
    ['drive path', 'C:\\evil.txt'],
    ['NUL in the name', 'a\u0000b.txt'],
    // Names that are invalid or mean something else on Windows.
    ['a Windows-forbidden character', 'sb/evil?.png'],
    ['an NTFS stream name', 'evil.txt:stream'],
    ['a trailing dot', 'evil.txt.'],
    ['a folder with a trailing space', 'sb /evil.png'],
    ['a device name', 'NUL'],
    ['a device name with an extension', 'sb/con.evil.png'],
    ['a device name as a folder', 'COM1/evil.png'],
  ])('rejects an archive with %s and leaves nothing behind', async (_label, entryName) => {
    const library = await open();
    const archive = makeZip([
      { name: 'ok.osu', data: sampleOsuFile() },
      { name: entryName, data: 'evil' },
    ]);

    for (const fileName of ['bad.osz', 'bad.osk']) {
      const result = await importBytes(library, tempRoot, fileName, archive);
      expect(outcome(result)).toEqual({ ok: false, code: 'UNSAFE_PATH' });
      if (!result.ok) expect(result.error.message).not.toMatch(/evil|tmp/);
    }

    await expectNoStoredData();
    expect(existsSync(path.join(tempRoot, 'evil.txt'))).toBe(false);
    expect(await library.listBeatmapSets()).toEqual([]);
    expect(await library.listSkins()).toEqual([]);
  });

  it('tells whether an import added, updated or left an item unchanged', async () => {
    const library = await open();
    const change = async (fileName: string, content: Uint8Array): Promise<unknown> => {
      const result = await importBytes(library, tempRoot, fileName, content);
      return result.ok ? result.change : result.error.code;
    };
    expect(await change('My Set.osz', simpleSet())).toBe('added');
    // The same contents again, whatever the archive's own bytes (the order of its entries).
    expect(await change('My Set.osz', simpleSet())).toBe('unchanged');
    expect(
      await change(
        'My Set.osz',
        makeZip([
          { name: 'audio.mp3', data: 'not really audio' },
          { name: 'Artist - Song (Mapper) [Easy].osu', data: sampleOsuFile({ version: 'Easy' }) },
        ]),
      ),
    ).toBe('unchanged');
    expect(await change('My Set.osz', simpleSet('Hard'))).toBe('updated');
    expect(
      await change('My Set.osz', simpleSet('Hard', [{ name: 'bg.jpg', data: 'not an image' }])),
    ).toBe('updated');
    expect(await change('My Set.osz', simpleSet('Hard'))).toBe('updated');
    expect((await library.listBeatmapSets()).map((set) => set.id)).toEqual(['imported:My Set']);

    const skin = makeZip([{ name: 'cursor.png', data: 'png' }]);
    expect(await change('Skin.osk', skin)).toBe('added');
    expect(await change('Skin.osk', skin)).toBe('unchanged');
    expect(await change('Skin.osk', makeZip([{ name: 'cursor.png', data: 'PNG' }]))).toBe(
      'updated',
    );
  });

  it('recognises an archive imported again without extracting it or touching the stored item', async () => {
    const library = await open();
    const change = async (fileName: string, content: Uint8Array): Promise<unknown> => {
      const result = await importBytes(library, tempRoot, fileName, content);
      return result.ok ? result.change : result.error.code;
    };
    const skin = makeZip([
      { name: 'Wrapped/cursor.png', data: 'png' },
      { name: 'Wrapped/sub/hitcircle.png', data: 'circle' },
      { name: 'Wrapped/notes.psd', data: 'skipped junk' },
    ]);
    expect(await change('Skin.osk', skin)).toBe('added');
    const folder = path.join(dataDir, 'skins', 'Skin');
    const before = (await stat(folder)).ino;
    expect(await change('Skin.osk', skin)).toBe('unchanged');
    // The same folder, not a fresh copy swapped in.
    expect((await stat(folder)).ino).toBe(before);
    // A file missing from the stored copy, or one extra, makes the import run in full.
    await rm(path.join(folder, 'sub', 'hitcircle.png'));
    expect(await change('Skin.osk', skin)).toBe('updated');
    expect(await readFile(path.join(folder, 'sub', 'hitcircle.png'), 'utf8')).toBe('circle');
    await writeFile(path.join(folder, 'extra.png'), 'x');
    expect(await change('Skin.osk', skin)).toBe('updated');
    expect(existsSync(path.join(folder, 'extra.png'))).toBe(false);

    // A set keeps its meta.json, and the date it was added, when imported again unchanged.
    expect(await change('My Set.osz', simpleSet())).toBe('added');
    const [added] = await library.listBeatmapSets();
    expect(await change('My Set.osz', simpleSet())).toBe('unchanged');
    expect(await library.listBeatmapSets()).toEqual([added]);
  });

  it('rejects an archive over the extracted size limit', async () => {
    const library = await open({ maxExtractedBytes: 3000 });
    const result = await importFile(
      library,
      'bomb.osz',
      simpleSet('Easy', [
        { name: 'a.bin', data: 'x'.repeat(2000) },
        { name: 'b.bin', data: 'x'.repeat(2000) },
      ]),
    );
    expect(result).toEqual({ ok: false, code: 'ARCHIVE_TOO_LARGE' });
    await expectNoStoredData();
  });

  it('rejects an archive that unpacks to over 100 times its packed size', async () => {
    const library = await open();
    const result = await importFile(
      library,
      'bomb.osz',
      makeZip([
        { name: 'Artist - Song (Mapper) [Easy].osu', data: sampleOsuFile({ version: 'Easy' }) },
        { name: 'zeros.bin', data: '\0'.repeat(70 * 1024 * 1024), deflate: true },
      ]),
    );
    expect(result).toEqual({ ok: false, code: 'ARCHIVE_TOO_LARGE' });
    await expectNoStoredData();
  });

  it('accepts a smaller silent file, and a large one that is not compressible', async () => {
    const library = await open();
    const result = await importFile(
      library,
      'fine.osz',
      makeZip([
        { name: 'Artist - Song (Mapper) [Easy].osu', data: sampleOsuFile({ version: 'Easy' }) },
        { name: 'zeros.bin', data: '\0'.repeat(8 * 1024 * 1024), deflate: true },
        { name: 'noise.bin', data: randomBytes(70 * 1024 * 1024), deflate: true },
      ]),
    );
    expect(result).toMatchObject({ ok: true });
  });

  it('rejects an archive with too many files', async () => {
    const library = await open({ maxExtractedFiles: 5 });
    const many = Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.png`, data: 'x' }));
    expect(await importFile(library, 'many.osk', makeZip(many))).toEqual({
      ok: false,
      code: 'TOO_MANY_FILES',
    });
    await expectNoStoredData();

    // Exactly at the limit is fine; skipped files do not count.
    const atLimit = [...many.slice(0, 5), { name: 'junk.psd', data: 'x' }];
    expect(await importFile(library, 'many.osk', makeZip(atLimit))).toMatchObject({ ok: true });
  });

  it('accepts a skin with thousands of files under the default limits', async () => {
    current = await openTestLibrary(dataDir);
    const frames = Array.from({ length: 6000 }, (_, i) => ({
      name: `frames/f-${i}.png`,
      data: 'x',
    }));
    expect(await importFile(current.library, 'big skin.osk', makeZip(frames))).toMatchObject({
      ok: true,
    });
    expect(
      Object.keys((await current.library.skinManifest('imported:big skin')).files),
    ).toHaveLength(6000);
  });

  it.each(['map.zip', 'map.osu', 'skin.osk.exe', 'noextension'])(
    'rejects a file named %s',
    async (fileName) => {
      const library = await open();
      expect(await importFile(library, fileName, simpleSet())).toEqual({
        ok: false,
        code: 'UNSUPPORTED_TYPE',
      });
      await expectNoStoredData();
    },
  );

  it('rejects a name without usable characters', async () => {
    const library = await open();
    expect(await importFile(library, '....osz', simpleSet())).toEqual({
      ok: false,
      code: 'INVALID_NAME',
    });
    await expectNoStoredData();
  });

  it('rejects relative paths, missing files and folders without naming them', async () => {
    const library = await open();
    const folder = path.join(tempRoot, 'folder.osz');
    await mkdir(folder);
    const results = await library.importPaths([
      'relative/set.osz',
      path.join(tempRoot, 'missing.osz'),
      folder,
    ]);
    expect(results.map(outcome)).toEqual([
      { ok: false, code: 'BAD_REQUEST' },
      { ok: false, code: 'NOT_FOUND' },
      { ok: false, code: 'BAD_REQUEST' },
    ]);
    for (const result of results) {
      if (!result.ok)
        expect(result.error.message).not.toMatch(
          /relative\/|missing\.osz|folder\.osz|ord-server-test/,
        );
    }
    await expectNoStoredData();
  });

  it('rejects content that is not a zip archive', async () => {
    const library = await open();
    expect(await importFile(library, 'fake.osz', Buffer.from('definitely not a zip file'))).toEqual(
      {
        ok: false,
        code: 'INVALID_ARCHIVE',
      },
    );
    await expectNoStoredData();
  });

  it('rejects a beatmap set without any osu!standard difficulty', async () => {
    const library = await open();
    const result = await importFile(
      library,
      'mania.osz',
      makeZip([{ name: 'mania.osu', data: sampleOsuFile({ mode: 3 }) }]),
    );
    expect(result).toEqual({ ok: false, code: 'NO_STANDARD_DIFFICULTY' });
    await expectNoStoredData();
  });

  it('keeps the previous version when a re-import fails', async () => {
    const library = await open();
    expect(await importFile(library, 'keep.osz', simpleSet('Good'))).toMatchObject({ ok: true });
    const treeBefore = await listTree(dataDir);

    const failed = await importFile(
      library,
      'keep.osz',
      makeZip([
        { name: 'new.osu', data: sampleOsuFile({ version: 'Bad' }) },
        { name: '../evil.txt', data: 'evil' },
      ]),
    );
    expect(failed).toEqual({ ok: false, code: 'UNSAFE_PATH' });

    expect(await listTree(dataDir)).toEqual(treeBefore);
    const sets = await library.listBeatmapSets();
    expect(sets[0]!.difficulties.map((entry) => entry.version)).toEqual(['Good']);
  });

  it('never changes the imported file', async () => {
    const library = await open();
    const dir = path.join(tempRoot, 'source');
    await mkdir(dir);
    const filePath = path.join(dir, 'set.osz');
    const archive = simpleSet();
    await writeFile(filePath, archive);
    await library.importPaths([filePath]);
    expect(await readdir(dir)).toEqual(['set.osz']);
    expect((await readFile(filePath)).equals(archive)).toBe(true);
  });

  it('reports NOT_FOUND for unknown ids', async () => {
    const library = await open();
    await expect(library.beatmapSetManifest('imported:nope')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(library.skinManifest('imported:nope')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(library.beatmapSetManifest('imported:__proto__')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(library.skinManifest('imported:../songs')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('finds items only under their own source', async () => {
    const library = await open();
    expect(await importFile(library, 'x.osz', simpleSet())).toMatchObject({ id: 'imported:x' });
    expect(
      await importFile(library, 'x.osk', makeZip([{ name: 'cursor.png', data: 'png' }])),
    ).toMatchObject({ id: 'imported:x' });
    for (const id of ['x', 'builtin:x', 'stable:x', 'lazer:x', 'other:x', ':x', 'imported:']) {
      await expect(library.beatmapSetManifest(id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(library.skinManifest(id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    // Ids are case-insensitive within a source, but the source prefix is not.
    expect((await library.beatmapSetManifest('imported:X')).id).toBe('imported:x');
    await expect(library.beatmapSetManifest('IMPORTED:x')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('single top-level folder', () => {
  it('unwraps a beatmap set wrapped in one folder', async () => {
    const library = await open();
    const result = await importFile(
      library,
      'wrapped.osz',
      makeZip([
        { name: 'Some Folder/', data: '' },
        { name: 'Some Folder/map.osu', data: sampleOsuFile() },
        { name: 'Some Folder/audio.mp3', data: 'audio' },
        { name: 'Some Folder/sb/bg.jpg', data: 'jpg' },
      ]),
    );
    expect(result).toEqual({ ok: true, type: 'beatmapset', id: 'imported:wrapped' });
    expect(await listTree(path.join(dataDir, 'songs', 'wrapped'))).toEqual([
      'audio.mp3',
      'map.osu',
      'meta.json',
      'sb',
      'sb/bg.jpg',
    ]);
    expect((await library.listBeatmapSets())[0]!.difficulties[0]!.filename).toBe('map.osu');
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
  });

  it('unwraps a skin wrapped in one folder and reads its skin.ini', async () => {
    const library = await open();
    await importFile(
      library,
      'wrapped.osk',
      makeZip([
        { name: 'MySkin\\Skin.ini', data: '[General]\nName: Wrapped Skin\n' },
        { name: 'MySkin\\cursor.png', data: 'png' },
        { name: 'MySkin\\fonts\\score-0.png', data: 'png' },
      ]),
    );
    expect(await library.listSkins()).toEqual([
      { id: 'imported:wrapped', name: 'Wrapped Skin', author: '', builtin: false },
    ]);
    expect({ ...(await library.skinManifest('imported:wrapped')).files }).toEqual({
      'skin.ini': 'Skin.ini',
      'cursor.png': 'cursor.png',
      'fonts/score-0.png': 'fonts/score-0.png',
    });
  });

  it('ignores skipped junk next to the folder when deciding to unwrap', async () => {
    const library = await open();
    const result = await importFile(
      library,
      'junk.osz',
      makeZip([
        { name: 'thumbs.db', data: 'db' },
        { name: 'notes.json', data: '{}' },
        { name: 'inner/map.osu', data: sampleOsuFile() },
      ]),
    );
    expect(result).toMatchObject({ ok: true });
    expect(await listTree(path.join(dataDir, 'songs', 'junk'))).toEqual(['map.osu', 'meta.json']);
  });

  it('does not unwrap when the top level has a file or two folders', async () => {
    const library = await open();
    await importFile(
      library,
      'flat.osk',
      makeZip([
        { name: 'readme.txt', data: 'hi' },
        { name: 'inner/skin.ini', data: '[General]\nName: Inner\n' },
      ]),
    );
    await importFile(
      library,
      'two.osk',
      makeZip([
        { name: 'a/skin.ini', data: '[General]\nName: A\n' },
        { name: 'b/cursor.png', data: 'png' },
      ]),
    );
    expect(Object.keys((await library.skinManifest('imported:flat')).files).sort()).toEqual([
      'inner/skin.ini',
      'readme.txt',
    ]);
    expect(Object.keys((await library.skinManifest('imported:two')).files).sort()).toEqual([
      'a/skin.ini',
      'b/cursor.png',
    ]);
    // A skin.ini that is not at the root is not the skin's configuration.
    expect((await library.listSkins()).map((skin) => skin.name)).toEqual(['flat', 'two']);
  });

  it('unwraps one level only', async () => {
    const library = await open();
    const nested = makeZip([{ name: 'outer/inner/map.osu', data: sampleOsuFile() }]);

    // .osu files must be at the root after unwrapping one level, so this set has no difficulty.
    expect(await importFile(library, 'nested.osz', nested)).toEqual({
      ok: false,
      code: 'NO_STANDARD_DIFFICULTY',
    });

    await importFile(library, 'nested.osk', nested);
    expect({ ...(await library.skinManifest('imported:nested')).files }).toEqual({
      'inner/map.osu': 'inner/map.osu',
    });
  });
});

describe('beatmap set manifest and case-insensitive file names', () => {
  it('lists files with lower-cased keys and resolves audio and background', async () => {
    const library = await open();
    const result = await importFile(
      library,
      'Case.osz',
      makeZip([
        { name: 'Map.OSU', data: sampleOsuFile({ audio: 'AUDIO.MP3', background: 'SB\\BG.JPG' }) },
        {
          name: 'dot.osu',
          data: sampleOsuFile({
            version: 'Dot',
            audio: './audio.MP3',
            background: '.\\sb\\bg.jpg',
          }),
        },
        { name: 'Audio.mp3', data: 'audio' },
        { name: 'sb/Bg.jpg', data: 'jpg' },
        { name: 'Soft-HitNormal2.wav', data: 'wav' },
        { name: '__proto__', data: 'odd but legal file name' },
      ]),
    );
    expect(result).toMatchObject({ ok: true });

    const manifest = await library.beatmapSetManifest('imported:Case');
    expect(manifest.id).toBe('imported:Case');
    expect(Object.entries(manifest.files).sort()).toEqual([
      ['__proto__', '__proto__'],
      ['audio.mp3', 'Audio.mp3'],
      ['dot.osu', 'dot.osu'],
      ['map.osu', 'Map.OSU'],
      ['sb/bg.jpg', 'sb/Bg.jpg'],
      ['soft-hitnormal2.wav', 'Soft-HitNormal2.wav'],
    ]);

    const sets = await library.listBeatmapSets();
    // A leading "./" in the .osu is ignored as well.
    expect(sets[0]!.difficulties.find((entry) => entry.filename === 'dot.osu')).toMatchObject({
      audio: 'Audio.mp3',
      background: 'sb/Bg.jpg',
    });
    expect(sets[0]!.difficulties.find((entry) => entry.filename === 'Map.OSU')).toMatchObject({
      audio: 'Audio.mp3',
      background: 'sb/Bg.jpg',
    });

    // The same answers after a restart (manifest rebuilt from disk, meta.json reused).
    const restarted = await open();
    expect(
      Object.entries((await restarted.beatmapSetManifest('imported:Case')).files).sort(),
    ).toEqual(Object.entries(manifest.files).sort());
    expect(await restarted.listBeatmapSets()).toEqual(sets);
  });
});

describe('ids with unusual characters', () => {
  const NAME = 'Song [TV Size] (a+b) #1 100% & é 曲 😀';

  it('work as folder names and survive a restart', async () => {
    const library = await open();
    const set = await importFile(
      library,
      `${NAME}.osz`,
      makeZip([
        { name: 'Artist - Song (x) [Hard #1 100%].osu', data: sampleOsuFile() },
        { name: 'audio.mp3', data: 'audio' },
      ]),
    );
    expect(set).toEqual({ ok: true, type: 'beatmapset', id: `imported:${NAME}` });
    const skin = await importFile(
      library,
      `${NAME}.osk`,
      makeZip([{ name: 'a b#c%.png', data: 'png' }]),
    );
    expect(skin).toEqual({ ok: true, type: 'skin', id: `imported:${NAME}` });

    expect(await readdir(path.join(dataDir, 'songs'))).toEqual([NAME]);
    expect(await readdir(path.join(dataDir, 'skins'))).toEqual([NAME]);
    const filename = (await library.listBeatmapSets())[0]!.difficulties[0]!.filename;
    const id = `imported:${NAME}`;
    expect((await library.beatmapSetManifest(id)).files[filename.toLowerCase()]).toBe(filename);
    expect({ ...(await library.skinManifest(id)).files }).toEqual({ 'a b#c%.png': 'a b#c%.png' });

    const restarted = await open();
    expect((await restarted.listBeatmapSets())[0]!.id).toBe(id);
    expect((await restarted.listSkins())[0]!.id).toBe(id);
  });

  it('keeps similar file names apart', async () => {
    const library = await open();
    for (const name of ['Song (TV Size).osz', 'Song [TV Size].osz', 'Song_TV_Size.osz']) {
      expect(
        await importFile(library, name, makeZip([{ name: 'a.osu', data: sampleOsuFile() }])),
      ).toMatchObject({ ok: true });
    }
    expect((await readdir(path.join(dataDir, 'songs'))).sort()).toEqual([
      'Song (TV Size)',
      'Song [TV Size]',
      'Song_TV_Size',
    ]);
  });
});

describe('long ids', () => {
  // File names themselves are limited to 255 bytes, so these stay below that.
  it.each([
    ['4-byte characters', '𠮷'.repeat(60), 60],
    ['3-byte characters', '漢'.repeat(83), 83],
    ['ASCII, truncated to 100 characters', 'x'.repeat(251), 100],
  ])('stores and reloads a file named with %s', async (_label, name, idLength) => {
    const library = await open();
    const set = await importBytes(
      library,
      tempRoot,
      `${name}.osz`,
      makeZip([{ name: 'a.osu', data: sampleOsuFile() }]),
    );
    const skin = await importBytes(
      library,
      tempRoot,
      `${name}.osk`,
      makeZip([{ name: 'cursor.png', data: 'png' }]),
    );
    if (!set.ok || !skin.ok) throw new Error('import failed');
    const id = set.id;
    expect(skin.id).toBe(id);
    expect(id.startsWith('imported:')).toBe(true);
    const folder = id.slice('imported:'.length);
    expect([...folder]).toHaveLength(idLength);
    expect(name.startsWith(folder)).toBe(true);
    expect(await readdir(path.join(dataDir, 'songs'))).toEqual([folder]);
    expect((await library.beatmapSetManifest(id)).files['a.osu']).toBe('a.osu');
    expect((await library.skinManifest(id)).files['cursor.png']).toBe('cursor.png');

    // Replacing it (which parks the old copy under the same name) works too.
    expect(
      outcome(
        await importBytes(
          library,
          tempRoot,
          `${name}.osz`,
          makeZip([{ name: 'a.osu', data: sampleOsuFile() }]),
        ),
      ),
    ).toMatchObject({
      ok: true,
    });
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
  });
});

describe('hostile or broken archives', () => {
  it('rejects an entry that inflates beyond its declared size', async () => {
    const library = await open({ maxExtractedBytes: 10_000 });
    const result = await importFile(
      library,
      'bomb.osz',
      makeZip([
        { name: 'a.osu', data: sampleOsuFile() },
        { name: 'bomb.bin', data: Buffer.alloc(5_000_000), deflate: true, declaredSize: 10 },
      ]),
    );
    expect(result).toEqual({ ok: false, code: 'INVALID_ARCHIVE' });
    await expectNoStoredData();
  });

  it('applies the size limit to deflated entries that declare their real size', async () => {
    const library = await open({ maxExtractedBytes: 10_000 });
    const result = await importFile(
      library,
      'big.osz',
      makeZip([
        { name: 'a.osu', data: sampleOsuFile() },
        { name: 'big.bin', data: Buffer.alloc(5_000_000), deflate: true },
      ]),
    );
    expect(result).toEqual({ ok: false, code: 'ARCHIVE_TOO_LARGE' });
    await expectNoStoredData();
  });

  it('rejects a file/directory name conflict without leaking local paths', async () => {
    const library = await open();
    for (const entries of [
      [
        { name: 'x', data: 'file' },
        { name: 'x/y.png', data: 'png' },
      ],
      [
        { name: 'x/y.png', data: 'png' },
        { name: 'x', data: 'file' },
      ],
    ]) {
      const result = await importBytes(library, tempRoot, 'conflict.osk', makeZip(entries));
      expect(outcome(result)).toEqual({ ok: false, code: 'INVALID_ARCHIVE' });
      const body = JSON.stringify(result.ok ? null : result.error);
      expect(body).not.toContain(tempRoot);
      expect(body).not.toMatch(/tmp|\/data\//);
    }
    await expectNoStoredData();
  });

  it('reads entry names that are not valid UTF-8', async () => {
    const library = await open();
    // 0xE9 alone is not valid UTF-8; it is read as Latin-1 "é".
    const archive = makeZip([{ name: 'caf\u0000.png', data: 'png' }]);
    archive[archive.indexOf('caf\u0000.png') + 3] = 0xe9;
    archive[archive.lastIndexOf('caf\u0000.png') + 3] = 0xe9;
    expect(await importFile(library, 'latin.osk', archive)).toMatchObject({ ok: true });
    expect({ ...(await library.skinManifest('imported:latin')).files }).toEqual({
      'café.png': 'café.png',
    });
  });

  it('imports entry names in a legacy code page (Shift-JIS read as Latin-1)', async () => {
    const library = await open();
    // Shift-JIS bytes without the UTF-8 flag: not valid UTF-8, so read as Latin-1, where the
    // lead bytes 0x95 and 0x96 become C1 control characters. The entry is still imported.
    const nameBytes = Uint8Array.from([0x95, 0x88, 0x96, 0xca, ...Buffer.from('.png')]);
    const archive = makeZip([{ name: '', nameBytes, data: 'png' }]);
    expect(await importFile(library, 'legacy.osk', archive)).toMatchObject({ ok: true });
    const name = Buffer.from(nameBytes).toString('latin1');
    expect(Object.values((await library.skinManifest('imported:legacy')).files)).toEqual([name]);
  });
});

describe('concurrent imports and recovery', () => {
  it('serialises concurrent imports of the same id', async () => {
    const library = await open();
    const versions = ['A', 'B', 'C', 'D', 'E', 'F'];
    const results = await Promise.all(
      versions.map((version) =>
        importFile(
          library,
          'race.osz',
          makeZip([
            { name: `${version}.osu`, data: sampleOsuFile({ version }) },
            { name: `only-${version}.wav`, data: version },
          ]),
        ),
      ),
    );
    for (const result of results)
      expect(result).toEqual({ ok: true, type: 'beatmapset', id: 'imported:race' });

    // Exactly one version survives, whole, and memory agrees with disk.
    const sets = await library.listBeatmapSets();
    expect(sets).toHaveLength(1);
    expect(sets[0]!.difficulties).toHaveLength(1);
    const winner = sets[0]!.difficulties[0]!.version;
    expect(versions).toContain(winner);
    expect(await listTree(path.join(dataDir, 'songs', 'race'))).toEqual(
      [`${winner}.osu`, 'meta.json', `only-${winner}.wav`].sort(),
    );
    expect(Object.keys((await library.beatmapSetManifest('imported:race')).files).sort()).toEqual([
      `${winner.toLowerCase()}.osu`,
      `only-${winner.toLowerCase()}.wav`,
    ]);
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
    expect(await readdir(path.join(dataDir, 'songs'))).toEqual(['race']);
  });

  it('restores data parked by an import that was interrupted mid-swap', async () => {
    const library = await open();
    await importFile(
      library,
      'kept.osz',
      makeZip([{ name: 'a.osu', data: sampleOsuFile({ version: 'Kept' }) }]),
    );
    await importFile(
      library,
      'newer.osz',
      makeZip([{ name: 'a.osu', data: sampleOsuFile({ version: 'Newer' }) }]),
    );
    await importFile(library, 'kept.osk', makeZip([{ name: 'cursor.png', data: 'png' }]));

    // Simulate a crash between the two renames: old data parked, final folder missing.
    const work = path.join(dataDir, '.ord-import-tmp', await crashedWorkDirName());
    await mkdir(path.join(work, 'previous', 'songs'), { recursive: true });
    await mkdir(path.join(work, 'previous', 'skins'), { recursive: true });
    await rename(path.join(dataDir, 'songs', 'kept'), path.join(work, 'previous', 'songs', 'kept'));
    await rename(path.join(dataDir, 'skins', 'kept'), path.join(work, 'previous', 'skins', 'kept'));
    // A parked copy whose replacement did arrive must not overwrite the replacement.
    await cp(
      path.join(work, 'previous', 'songs', 'kept'),
      path.join(work, 'previous', 'songs', 'newer'),
      {
        recursive: true,
      },
    );

    const restarted = await open();
    const sets = await restarted.listBeatmapSets();
    expect(sets.map((set) => [set.id, set.difficulties[0]!.version]).sort()).toEqual([
      ['imported:kept', 'Kept'],
      ['imported:newer', 'Newer'],
    ]);
    expect((await restarted.listSkins()).map((skin) => skin.id)).toEqual(['imported:kept']);
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
  });

  it('starts with folders that are not beatmap sets and leaves them alone', async () => {
    await open();
    await mkdir(path.join(dataDir, 'songs', 'empty'));
    await writeFile(path.join(dataDir, 'songs', 'stray-file.txt'), 'x');
    await writeFile(path.join(dataDir, 'skins', 'stray-file.txt'), 'x');
    const library = await open();
    expect(await library.listBeatmapSets()).toEqual([]);
    expect(await library.listSkins()).toEqual([]);
    expect(existsSync(path.join(dataDir, 'songs', 'empty'))).toBe(true);
    await rm(path.join(dataDir, 'songs', 'stray-file.txt'));
  });
});

describe('a set imported under a name of its own', () => {
  const own = async (library: LibraryService, content: Buffer) => {
    const file = path.join(tempRoot, 'download.osz');
    await writeFile(file, content);
    const [result] = await library.importPaths([file], { ownName: true });
    if (!result!.ok) throw new Error(result!.error.message);
    return { id: result!.id, change: result!.change };
  };

  it('is found again under its name or the longer one, and never replaces a set', async () => {
    const library = await open();
    const name = 'imported:Test Artist - Test Song';
    expect(await own(library, simpleSet('One'))).toEqual({ id: name, change: 'added' });
    expect(await own(library, simpleSet('One'))).toEqual({ id: name, change: 'unchanged' });
    const second = await own(library, simpleSet('Two'));
    expect(second).toEqual({ id: expect.stringMatching(/ \([0-9a-f]{8}\)$/), change: 'added' });
    expect(await own(library, simpleSet('Two'))).toEqual({ ...second, change: 'unchanged' });
    // The set under the longer name was changed since: that one stays too.
    await writeFile(path.join(dataDir, 'songs', second.id.slice(9), 'audio.mp3'), 'mine');
    const third = await own(library, simpleSet('Two'));
    expect(third).toEqual({ id: `${second.id} 2`, change: 'added' });
    const versions = (await library.listBeatmapSets()).map((set) => [
      set.id,
      set.difficulties[0]!.version,
    ]);
    expect(Object.fromEntries(versions)).toEqual({
      [name]: 'One',
      [second.id]: 'Two',
      [third.id]: 'Two',
    });
  });

  it('keeps names apart that are too long for a folder, or have nothing to use', async () => {
    const library = await open();
    const titled = (title: string, version: string) =>
      makeZip([{ name: 'a.osu', data: sampleOsuFile({ title, version }) }]);
    for (const title of ['𝄞'.repeat(200), 'x'.repeat(300), '???']) {
      const first = await own(library, titled(title, 'One'));
      const second = await own(library, titled(title, 'Two'));
      expect([first.change, second.change]).toEqual(['added', 'added']);
      expect(second.id).toMatch(/ \([0-9a-f]{8}\)$/);
    }
    expect(await library.listBeatmapSets()).toHaveLength(6);
  });
});
