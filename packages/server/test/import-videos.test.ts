// Importing a beatmap's video from an .osz: which videos are listed and kept, the flag, and
// importing a set again to add the video it lacks. The archives are made here, with a few bytes
// in place of a video.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LibraryService } from '../src/index.ts';
import { listTree, makeTempRoot, makeZip, openTestLibrary, removeTempRoot } from './helpers.ts';
import { osuFile } from '../../../test-support/osu-file.ts';

let tempRoot: string;
let dataDir: string;
let library: LibraryService;

beforeEach(async () => {
  tempRoot = await makeTempRoot();
  dataDir = path.join(tempRoot, 'data');
  library = (await openTestLibrary(dataDir)).library;
});

afterEach(async () => {
  await removeTempRoot(tempRoot);
});

/** A difficulty whose `[Events]` hold `events`. */
function difficulty(version: string, events: string[]): string {
  return osuFile({
    metadata: { Title: 'Song', Artist: 'Artist', Creator: 'Mapper', Version: version },
    events,
    hitObjects: ['100,100,1000,5,0,0:0:0:0:'],
  });
}

const VIDEO = 'v'.repeat(1000);

/** A set whose difficulty names `intro.mp4`; the archive also holds a video that nothing names. */
function setWithVideo(): Buffer {
  return makeZip([
    { name: 'a [Easy].osu', data: difficulty('Easy', ['Video,-200,"intro.mp4"']) },
    { name: 'audio.mp3', data: 'audio' },
    { name: 'intro.mp4', data: VIDEO },
    { name: 'unused.avi', data: 'u'.repeat(50) },
  ]);
}

let sources = 0;

async function archive(name: string, content: Uint8Array): Promise<string> {
  const dir = path.join(tempRoot, `src-${sources++}`);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  await writeFile(file, content);
  return file;
}

const songs = (): Promise<string[]> => listTree(path.join(dataDir, 'songs'));

describe('listing the videos of an archive', () => {
  it('lists only the video a beatmap names, with its size, and extracts nothing', async () => {
    const file = await archive('Set.osz', setWithVideo());
    expect(await library.listImportVideos([file])).toEqual([
      { name: 'Artist - Song', bytes: VIDEO.length },
    ]);
    expect(await songs()).toEqual([]);
  });

  it('answers null for an archive without a named video, and for what is no archive', async () => {
    const none = await archive(
      'None.osz',
      makeZip([
        { name: 'a [Easy].osu', data: difficulty('Easy', ['0,0,"bg.jpg",0,0']) },
        // Named by nothing: left out as every video is without the flag.
        { name: 'loose.mp4', data: VIDEO },
      ]),
    );
    const missing = await archive(
      'Missing.osz',
      makeZip([{ name: 'a [Easy].osu', data: difficulty('Easy', ['Video,0,"gone.mp4"']) }]),
    );
    const broken = await archive('Broken.osz', Buffer.from('not a zip'));
    const skin = await archive('Skin.osk', makeZip([{ name: 'cursor.png', data: 'png' }]));
    expect(
      await library.listImportVideos([none, missing, broken, skin, '/no/such/file.osz']),
    ).toEqual([null, null, null, null, null]);
  });

  it('finds the video next to its difficulty in a wrapping folder, in any case, once', async () => {
    const file = await archive(
      'Wrapped.osz',
      makeZip([
        { name: 'Folder/a [Easy].osu', data: difficulty('Easy', ['Video,0,"Clips\\\\Intro.MP4"']) },
        { name: 'Folder/a [Hard].osu', data: difficulty('Hard', ['Video,0,"clips/intro.mp4"']) },
        { name: 'Folder/clips/intro.mp4', data: VIDEO },
      ]),
    );
    expect(await library.listImportVideos([file])).toEqual([
      { name: 'Artist - Song', bytes: VIDEO.length },
    ]);
  });

  it('sums the videos of the difficulties', async () => {
    const file = await archive(
      'Two.osz',
      makeZip([
        { name: 'a [Easy].osu', data: difficulty('Easy', ['Video,0,"one.mp4"']) },
        { name: 'a [Hard].osu', data: difficulty('Hard', ['Video,0,"two.avi"']) },
        { name: 'one.mp4', data: 'a'.repeat(10) },
        { name: 'two.avi', data: 'b'.repeat(25) },
      ]),
    );
    expect(await library.listImportVideos([file])).toEqual([{ name: 'Artist - Song', bytes: 35 }]);
  });
});

describe('importing the video', () => {
  it('leaves every video out without the flag', async () => {
    const file = await archive('Set.osz', setWithVideo());
    const [result] = await library.importPaths([file]);
    expect(result).toMatchObject({ ok: true, change: 'added' });
    expect(await songs()).toEqual(['Set', 'Set/a [Easy].osu', 'Set/audio.mp3', 'Set/meta.json']);
  });

  it('keeps only the named video with the flag', async () => {
    const file = await archive('Set.osz', setWithVideo());
    const [result] = await library.importPaths([file], { videos: true });
    expect(result).toMatchObject({ ok: true, change: 'added' });
    expect(await songs()).toEqual([
      'Set',
      'Set/a [Easy].osu',
      'Set/audio.mp3',
      'Set/intro.mp4',
      'Set/meta.json',
    ]);
    const manifest = await library.beatmapSetManifest('imported:Set');
    expect(manifest.files['intro.mp4']).toBe('intro.mp4');
    expect(await readFile(path.join(dataDir, 'songs', 'Set', 'intro.mp4'), 'utf8')).toBe(VIDEO);
  });

  it('keeps nothing extra for a set without a named video', async () => {
    const file = await archive(
      'Plain.osz',
      makeZip([
        { name: 'a [Easy].osu', data: difficulty('Easy', ['0,0,"bg.jpg",0,0']) },
        { name: 'loose.mp4', data: VIDEO },
      ]),
    );
    await library.importPaths([file], { videos: true });
    expect(await songs()).toEqual(['Plain', 'Plain/a [Easy].osu', 'Plain/meta.json']);
  });
});

describe('importing a set again', () => {
  it('adds the missing video to the stored set and changes nothing else', async () => {
    const file = await archive('Set.osz', setWithVideo());
    await library.importPaths([file]);
    const folder = path.join(dataDir, 'songs', 'Set');
    const metaBefore = await readFile(path.join(folder, 'meta.json'), 'utf8');

    const [again] = await library.importPaths([file], { videos: true });

    expect(again).toMatchObject({ ok: true, id: 'imported:Set', change: 'updated' });
    expect(await songs()).toEqual([
      'Set',
      'Set/a [Easy].osu',
      'Set/audio.mp3',
      'Set/intro.mp4',
      'Set/meta.json',
    ]);
    expect(await readFile(path.join(folder, 'meta.json'), 'utf8')).toBe(metaBefore);
    expect(await readFile(path.join(folder, 'intro.mp4'), 'utf8')).toBe(VIDEO);
    // The list of the set's files follows.
    expect((await library.beatmapSetManifest('imported:Set')).files['intro.mp4']).toBe('intro.mp4');
    // Nothing is left of the import's work.
    expect(await listTree(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
  });

  it('is unchanged once the video is there, with or without the flag', async () => {
    const file = await archive('Set.osz', setWithVideo());
    await library.importPaths([file], { videos: true });
    expect(await library.importPaths([file], { videos: true })).toMatchObject([
      { ok: true, change: 'unchanged' },
    ]);
    // Not asking for videos does not take the stored one away.
    expect(await library.importPaths([file])).toMatchObject([{ ok: true, change: 'unchanged' }]);
    expect(await songs()).toContain('Set/intro.mp4');
  });

  it('does not add the video without the flag', async () => {
    const file = await archive('Set.osz', setWithVideo());
    await library.importPaths([file]);
    expect(await library.importPaths([file])).toMatchObject([{ ok: true, change: 'unchanged' }]);
    expect(await songs()).not.toContain('Set/intro.mp4');
  });

  it('replaces the set as a whole when the archive differs, with the video', async () => {
    await library.importPaths([await archive('Set.osz', setWithVideo())]);
    const changed = makeZip([
      { name: 'a [Easy].osu', data: difficulty('Easy', ['Video,0,"intro.mp4"']) },
      { name: 'audio.mp3', data: 'other audio' },
      { name: 'intro.mp4', data: VIDEO },
    ]);
    const [result] = await library.importPaths([await archive('Set.osz', changed)], {
      videos: true,
    });
    expect(result).toMatchObject({ ok: true, change: 'updated' });
    expect(await songs()).toContain('Set/intro.mp4');
    expect(await readFile(path.join(dataDir, 'songs', 'Set', 'audio.mp3'), 'utf8')).toBe(
      'other audio',
    );
  });

  it('keeps the stored video when a changed archive replaces the set without videos', async () => {
    await library.importPaths([await archive('Set.osz', setWithVideo())], { videos: true });
    const changed = makeZip([
      { name: 'a [Easy].osu', data: difficulty('Easy', ['Video,0,"intro.mp4"']) },
      { name: 'audio.mp3', data: 'other audio' },
      { name: 'intro.mp4', data: 'a different video' },
      { name: 'unused.avi', data: 'u' },
    ]);
    const [result] = await library.importPaths([await archive('Set.osz', changed)]);
    expect(result).toMatchObject({ ok: true, change: 'updated' });
    const folder = path.join(dataDir, 'songs', 'Set');
    expect(await readFile(path.join(folder, 'audio.mp3'), 'utf8')).toBe('other audio');
    // The stored video stays; the one the archive holds is not imported, nor is the unnamed one.
    expect(await readFile(path.join(folder, 'intro.mp4'), 'utf8')).toBe(VIDEO);
    expect(await songs()).not.toContain('Set/unused.avi');
  });
});

describe('what an archive can make the listing do', () => {
  it("finds no video for a Video event that leaves the beatmap's folder", async () => {
    for (const named of ['../x.mp4', '/x.mp4', 'C:\\x.mp4', '..\\x.mp4']) {
      const file = await archive(
        'Out.osz',
        makeZip([
          { name: 'F/a [Easy].osu', data: difficulty('Easy', [`Video,0,"${named}"`]) },
          { name: 'x.mp4', data: VIDEO },
          { name: 'F/x.mp4', data: VIDEO },
        ]),
      );
      // `F/x.mp4` exists, but a path out of the folder does not name it.
      const [offer] = await library.listImportVideos([file]);
      expect(offer, named).toBeNull();
    }
  });

  it('finds no video in an archive with an unsafe name, and the import reports it', async () => {
    const file = await archive(
      'Unsafe.osz',
      makeZip([
        { name: 'a [Easy].osu', data: difficulty('Easy', ['Video,0,"intro.mp4"']) },
        { name: 'intro.mp4', data: VIDEO },
        { name: '../evil.mp4', data: VIDEO },
      ]),
    );
    expect(await library.listImportVideos([file])).toEqual([null]);
    expect(await library.importPaths([file], { videos: true })).toMatchObject([
      { ok: false, error: { code: 'UNSAFE_PATH' } },
    ]);
    expect(await songs()).toEqual([]);
  });

  it('does not read a difficulty larger than 8 MiB', async () => {
    const big = `${difficulty('Easy', ['Video,0,"intro.mp4"'])}\n// ${'x'.repeat(8 * 1024 * 1024)}\n`;
    const file = await archive(
      'Big.osz',
      makeZip([
        { name: 'a [Easy].osu', data: big, deflate: true },
        { name: 'intro.mp4', data: VIDEO },
      ]),
    );
    expect(await library.listImportVideos([file])).toEqual([null]);
  });

  it('holds the videos added to a stored set to the size limit of an import', async () => {
    const plain = [
      { name: 'a [Easy].osu', data: difficulty('Easy', ['Video,0,"intro.mp4"']) },
      { name: 'audio.mp3', data: 'audio' },
    ];
    const limit = plain.reduce((sum, entry) => sum + entry.data.length, 0) + 100;
    library = (await openTestLibrary(dataDir, { limits: { maxExtractedBytes: limit } })).library;
    const file = await archive('Set.osz', makeZip([...plain, { name: 'intro.mp4', data: VIDEO }]));
    expect(await library.importPaths([file])).toMatchObject([{ ok: true, change: 'added' }]);
    expect(await library.importPaths([file], { videos: true })).toMatchObject([
      { ok: false, error: { code: 'ARCHIVE_TOO_LARGE' } },
    ]);
    expect(await songs()).not.toContain('Set/intro.mp4');
  });
});
