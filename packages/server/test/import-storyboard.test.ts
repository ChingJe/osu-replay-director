// Importing a beatmap set again to add the storyboard file it lacks: sets imported before
// storyboards were kept have every file of their archive but the .osb. The archives are made here.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LibraryService } from '../src/index.ts';
import { compareArchiveToFolder } from '../src/import/archive-match.ts';
import { NO_VIDEOS } from '../src/import/extract.ts';
import { DEFAULT_IMPORT_LIMITS } from '../src/model/limits.ts';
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

const OSB = '[Events]\nSprite,Overlay,Centre,"sb/dot.png",320,240\n F,0,0,1000,1\n';
const VIDEO = 'v'.repeat(1000);

/** The files of the set, with the storyboard or without (as an older import stored it). */
function entries(options: { osb: boolean; video?: boolean; audio?: string }) {
  return [
    {
      name: 'a [Easy].osu',
      data: osuFile({
        metadata: { Title: 'Song', Artist: 'Artist', Creator: 'Mapper', Version: 'Easy' },
        events: options.video === true ? ['Video,0,"intro.mp4"'] : [],
        hitObjects: ['100,100,1000,5,0,0:0:0:0:'],
      }),
    },
    { name: 'audio.mp3', data: options.audio ?? 'audio' },
    { name: 'sb/dot.png', data: 'png' },
    ...(options.osb ? [{ name: 'Artist - Song (Mapper).osb', data: OSB }] : []),
    ...(options.video === true ? [{ name: 'intro.mp4', data: VIDEO }] : []),
  ];
}

let sources = 0;

/** Writes an archive named `Set.osz` in a folder of its own. */
async function archive(content: Uint8Array): Promise<string> {
  const dir = path.join(tempRoot, `src-${sources++}`);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, 'Set.osz');
  await writeFile(file, content);
  return file;
}

const folder = (): string => path.join(dataDir, 'songs', 'Set');
const songs = (): Promise<string[]> => listTree(path.join(dataDir, 'songs'));

/** When each file of the stored set was last written, by name. */
async function writtenTimes(names: readonly string[]): Promise<Record<string, number>> {
  const times: Record<string, number> = {};
  for (const name of names) times[name] = (await stat(path.join(folder(), name))).mtimeMs;
  return times;
}

/** A stored set as an older import left it: every file of the archive but the storyboard. */
async function storeWithoutStoryboard(options: { video?: boolean } = {}): Promise<void> {
  const [stored] = await library.importPaths([
    await archive(makeZip(entries({ osb: false, ...options }))),
  ]);
  expect(stored).toMatchObject({ ok: true, change: 'added' });
}

describe('importing a set again that lacks its storyboard', () => {
  it('adds the storyboard alone, without asking for videos, and keeps the rest as it was', async () => {
    await storeWithoutStoryboard();
    const meta = await readFile(path.join(folder(), 'meta.json'), 'utf8');
    const kept = ['a [Easy].osu', 'audio.mp3', 'sb/dot.png', 'meta.json'];
    const before = await writtenTimes(kept);

    const [again] = await library.importPaths([await archive(makeZip(entries({ osb: true })))]);

    expect(again).toMatchObject({ ok: true, id: 'imported:Set', change: 'updated' });
    expect(await songs()).toEqual([
      'Set',
      'Set/Artist - Song (Mapper).osb',
      'Set/a [Easy].osu',
      'Set/audio.mp3',
      'Set/meta.json',
      'Set/sb',
      'Set/sb/dot.png',
    ]);
    expect(await readFile(path.join(folder(), 'Artist - Song (Mapper).osb'), 'utf8')).toBe(OSB);
    // The date it was added and every other file stay as they were.
    expect(await readFile(path.join(folder(), 'meta.json'), 'utf8')).toBe(meta);
    expect(await writtenTimes(kept)).toEqual(before);
    // The list of the set's files follows, so the storyboard is found.
    expect(
      (await library.beatmapSetManifest('imported:Set')).files['artist - song (mapper).osb'],
    ).toBe('Artist - Song (Mapper).osb');
    expect(await listTree(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
    // Once it is there, the same archive changes nothing.
    expect(
      await library.importPaths([await archive(makeZip(entries({ osb: true })))]),
    ).toMatchObject([{ ok: true, change: 'unchanged' }]);
  });

  it('adds the storyboard but not the video without videos asked for, and both with them', async () => {
    await storeWithoutStoryboard({ video: true });
    const full = await archive(makeZip(entries({ osb: true, video: true })));
    expect(await library.importPaths([full])).toMatchObject([{ ok: true, change: 'updated' }]);
    expect(await songs()).toContain('Set/Artist - Song (Mapper).osb');
    expect(await songs()).not.toContain('Set/intro.mp4');
    expect(await library.importPaths([full], { videos: true })).toMatchObject([
      { ok: true, change: 'updated' },
    ]);
    expect(await songs()).toContain('Set/intro.mp4');
  });

  it('adds the storyboard and the video together when videos are asked for', async () => {
    await storeWithoutStoryboard({ video: true });
    const meta = await readFile(path.join(folder(), 'meta.json'), 'utf8');
    const full = await archive(makeZip(entries({ osb: true, video: true })));
    expect(await library.importPaths([full], { videos: true })).toMatchObject([
      { ok: true, change: 'updated' },
    ]);
    expect(await songs()).toEqual(
      expect.arrayContaining(['Set/Artist - Song (Mapper).osb', 'Set/intro.mp4']),
    );
    expect(await readFile(path.join(folder(), 'meta.json'), 'utf8')).toBe(meta);
  });

  it('replaces the set as a whole when another file differs too', async () => {
    await storeWithoutStoryboard();
    // The first import is dated long ago, so a kept date cannot pass for a new one.
    const metaFile = path.join(folder(), 'meta.json');
    const first = JSON.parse(await readFile(metaFile, 'utf8')) as Record<string, unknown>;
    await writeFile(metaFile, JSON.stringify({ ...first, dateAdded: 1 }));
    const changed = await archive(makeZip(entries({ osb: true, audio: 'other audio' })));
    const before = Date.now();
    expect(await library.importPaths([changed])).toMatchObject([{ ok: true, change: 'updated' }]);
    expect(await readFile(path.join(folder(), 'audio.mp3'), 'utf8')).toBe('other audio');
    expect(await songs()).toContain('Set/Artist - Song (Mapper).osb');
    // A replaced set is added anew: its date is that of this import, not of the first.
    const meta = JSON.parse(await readFile(metaFile, 'utf8')) as { dateAdded: number };
    expect(meta.dateAdded).toBeGreaterThanOrEqual(before);
  });
});

describe('compareArchiveToFolder and a missing storyboard', () => {
  it('names the missing storyboard only when asked to fill storyboards', async () => {
    const dir = path.join(tempRoot, 'stored');
    await mkdir(path.join(dir, 'sb'), { recursive: true });
    for (const entry of entries({ osb: false })) {
      await writeFile(path.join(dir, ...entry.name.split('/')), entry.data);
    }
    const zip = await archive(makeZip(entries({ osb: true })));
    expect(
      await compareArchiveToFolder(zip, dir, DEFAULT_IMPORT_LIMITS, undefined, NO_VIDEOS, true),
    ).toEqual([
      {
        archivePath: 'Artist - Song (Mapper).osb',
        folderPath: 'Artist - Song (Mapper).osb',
        kind: 'storyboard',
      },
    ]);
    // A skin's folder that lacks a file is not the same, whatever its name.
    expect(await compareArchiveToFolder(zip, dir, DEFAULT_IMPORT_LIMITS)).toBeNull();
  });

  it('names a missing storyboard whose extension is in capitals', async () => {
    const dir = path.join(tempRoot, 'stored');
    await mkdir(path.join(dir, 'sb'), { recursive: true });
    for (const entry of entries({ osb: false })) {
      await writeFile(path.join(dir, ...entry.name.split('/')), entry.data);
    }
    const zip = await archive(
      makeZip([...entries({ osb: false }), { name: 'Artist - Song (Mapper).OSB', data: OSB }]),
    );
    expect(
      await compareArchiveToFolder(zip, dir, DEFAULT_IMPORT_LIMITS, undefined, NO_VIDEOS, true),
    ).toEqual([
      {
        archivePath: 'Artist - Song (Mapper).OSB',
        folderPath: 'Artist - Song (Mapper).OSB',
        kind: 'storyboard',
      },
    ]);
  });
});
