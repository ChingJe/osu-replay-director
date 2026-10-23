import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { osuFile, sampleOsuFile } from '../../../test-support/osu-file.ts';
import { makeFakeStableInstall, snapshotTree } from '../../../test-support/stable-install.ts';
import type { FakeStableInstall } from '../../../test-support/stable-install.ts';
import type { ScanProgress } from '../src/installs/scan-progress.ts';
import {
  headThroughBackground,
  readBackgroundCache,
  readBackgroundName,
  readBackgrounds,
  stableBackgroundsPath,
} from '../src/installs/stable/stable-backgrounds.ts';
import type { BackgroundNames } from '../src/installs/stable/stable-backgrounds.ts';
import { scanStable } from '../src/installs/stable/stable-index.ts';
import { isCaseSensitiveDir, makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function osuWith(name: string, text: string): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, text);
  return file;
}

describe('readBackgroundName', () => {
  it('reads the background event of [Events], as the beatmap parser names it', async () => {
    expect(await readBackgroundName(await osuWith('a.osu', sampleOsuFile()))).toBe('bg.jpg');
    const text = osuFile({
      events: [
        '//Background and Video events',
        'Video,0,"intro.mp4"',
        '0,0,"sub\\BG Image.png",0,0',
      ],
    });
    expect(await readBackgroundName(await osuWith('b.osu', text))).toBe('sub/BG Image.png');
  });

  it('stops at the first background, before the rest of a long file', async () => {
    const storyboard = Array.from({ length: 20_000 }, (_, i) => ` M,0,${i},,320,240`);
    const text = osuFile({
      events: ['0,0,"first.jpg",0,0', 'Sprite,Foreground,Centre,"x.png",320,240', ...storyboard],
    });
    expect(text.length).toBeGreaterThan(200_000);
    expect(await readBackgroundName(await osuWith('long.osu', text))).toBe('first.jpg');
  });

  it('is null without a background, for unsafe names and for what is no beatmap', async () => {
    expect(await readBackgroundName(await osuWith('none.osu', osuFile({ events: [] })))).toBe(null);
    const unsafe = osuFile({ events: ['0,0,"../../secret.jpg",0,0'] });
    expect(await readBackgroundName(await osuWith('unsafe.osu', unsafe))).toBeNull();
    expect(await readBackgroundName(await osuWith('junk.osu', 'not a beatmap'))).toBeNull();
    expect(await readBackgroundName(await osuWith('empty.osu', ''))).toBeNull();
  });

  it('reads files with a byte order mark and Windows line ends', async () => {
    const text = `\uFEFF${sampleOsuFile().replaceAll('\n', '\r\n')}`;
    expect(await readBackgroundName(await osuWith('bom.osu', text))).toBe('bg.jpg');
  });
});

describe('headThroughBackground', () => {
  it('needs the whole line of the event, or the section after [Events]', () => {
    const head = 'osu file format v14\n[Events]\n0,0,"bg.jpg"';
    expect(headThroughBackground(head, false)).toBeNull();
    expect(headThroughBackground(`${head},0,0\n[TimingPoints]\n`, false)).toBe(`${head},0,0\n`);
    const none = 'osu file format v14\n[Events]\n//nothing\n[TimingPoints]\n0,500\n';
    expect(headThroughBackground(none, false)).toBe('osu file format v14\n[Events]\n//nothing\n');
    expect(headThroughBackground('osu file format v14\n[General]\n', true)).toBe(
      'osu file format v14\n[General]\n',
    );
  });
});

describe('stable backgrounds after a scan', () => {
  let install: FakeStableInstall;
  let cacheDir: string;
  let warnings: string[];

  beforeEach(async () => {
    install = await makeFakeStableInstall(path.join(root, 'osu!'));
    cacheDir = path.join(root, 'cache');
    warnings = [];
  });

  const scan = () =>
    scanStable({ root: install.root, cacheDir, warn: (message) => warnings.push(message) });

  /** Reads the backgrounds a scan's index lacks, as the stable adapter does after the scan. */
  async function refine(result: Awaited<ReturnType<typeof scan>>, progress: ScanProgress[] = []) {
    const found: BackgroundNames[] = [];
    await readBackgrounds({
      tasks: result.index.backgroundTasks(result.backgrounds),
      known: result.backgrounds,
      cacheDir,
      onProgress: (step) => progress.push(step),
      onFound: (names) => {
        found.push(names);
        result.index.addBackgrounds(names);
      },
      warn: (message) => warnings.push(message),
    });
    return found;
  }

  const backgrounds = (result: Awaited<ReturnType<typeof scan>>) =>
    Object.fromEntries(
      result.index
        .listBeatmapSets()
        .flatMap((set) => set.difficulties.map((d) => [d.filename, d.background])),
    );

  it('reads the .osu files osu!.db describes, once, and caches the names by MD5', async () => {
    const before = await snapshotTree(install.root);
    const first = await scan();
    // osu!.db names no background; the scanned set (gamma) has its own already.
    expect(backgrounds(first)).toEqual({
      'alpha.osu': null,
      'beta easy.osu': null,
      // The archive-less folder has no bg.jpg: a scanned set names only existing files.
      'gamma.osu': null,
    });
    expect(first.index.backgroundTasks(first.backgrounds).map((task) => task.md5)).toEqual([
      install.md5.alpha,
      install.md5.betaEasy,
    ]);
    const progress: ScanProgress[] = [];
    const found = await refine(first, progress);
    expect(found).toHaveLength(1);
    expect(backgrounds(first)).toEqual({
      'alpha.osu': 'bg.jpg',
      'beta easy.osu': 'bg.jpg',
      'gamma.osu': null,
    });
    expect(progress.at(0)).toEqual({ phase: 'backgrounds', done: 0, total: 2 });
    expect(progress.at(-1)).toEqual({ phase: 'backgrounds', done: 2, total: 2 });
    expect(JSON.parse(await readFile(stableBackgroundsPath(cacheDir), 'utf-8'))).toEqual({
      format: 1,
      backgrounds: { [install.md5.alpha]: 'bg.jpg', [install.md5.betaEasy]: 'bg.jpg' },
    });

    // The next scan lists them at once and reads nothing.
    const second = await scan();
    expect(backgrounds(second)['alpha.osu']).toBe('bg.jpg');
    expect(second.index.backgroundTasks(second.backgrounds)).toEqual([]);
    expect(await snapshotTree(install.root)).toEqual(before);
    expect(warnings).toEqual([]);
  });

  it('finds a .osu whose case differs from osu!.db’s, and tries a missing one again', async () => {
    const folder = path.join(install.root, 'Songs', install.folders.alpha);
    if (await isCaseSensitiveDir(folder)) {
      await rename(path.join(folder, 'alpha.osu'), path.join(folder, 'ALPHA.osu'));
    }
    const betaFolder = path.join(install.root, 'Songs', install.folders.beta);
    await rename(path.join(betaFolder, 'beta easy.osu'), path.join(betaFolder, 'moved.osu'));
    const result = await scan();
    await refine(result);
    expect(backgrounds(result)['alpha.osu']).toBe('bg.jpg');
    // Gone: no background for now, and not cached, so that the next scan reads it again.
    expect(backgrounds(result)['beta easy.osu']).toBeNull();
    expect((await readBackgroundCache(cacheDir)).has(install.md5.betaEasy)).toBe(false);
    await rename(path.join(betaFolder, 'moved.osu'), path.join(betaFolder, 'beta easy.osu'));
    const next = await scan();
    expect(next.index.backgroundTasks(next.backgrounds).map((task) => task.md5)).toEqual([
      install.md5.betaEasy,
    ]);
    await refine(next);
    expect(backgrounds(next)['beta easy.osu']).toBe('bg.jpg');
    expect(warnings).toEqual([]);
  });

  it('does not cache a file it could not read, and reads it on the next scan', async () => {
    const folder = path.join(install.root, 'Songs', install.folders.alpha);
    const file = path.join(folder, 'alpha.osu');
    const text = await readFile(file);
    // A folder in the file's place: opening it works, reading it fails (EISDIR).
    await rm(file);
    await mkdir(file);
    const result = await scan();
    await refine(result);
    expect(backgrounds(result)['alpha.osu']).toBeNull();
    expect((await readBackgroundCache(cacheDir)).has(install.md5.alpha)).toBe(false);
    expect(warnings).toEqual(['1 stable beatmap file(s) could not be read for their background.']);
    await rm(file, { recursive: true });
    await writeFile(file, text);
    const next = await scan();
    await refine(next);
    expect(backgrounds(next)['alpha.osu']).toBe('bg.jpg');
  });

  it('hands out and saves what it read when it is cancelled', async () => {
    const result = await scan();
    const controller = new AbortController();
    let found = 0;
    await expect(
      readBackgrounds({
        tasks: result.index.backgroundTasks(result.backgrounds),
        known: result.backgrounds,
        cacheDir,
        signal: controller.signal,
        onProgress: (step) => {
          if (step.done === 1) controller.abort();
        },
        onFound: (names) => {
          found += names.size;
        },
        warn: () => {},
      }),
    ).rejects.toThrow();
    expect(found).toBeGreaterThanOrEqual(1);
    expect((await readBackgroundCache(cacheDir)).size).toBe(found);
  });

  it('throws away a cache that is malformed', async () => {
    await mkdir(path.dirname(stableBackgroundsPath(cacheDir)), { recursive: true });
    for (const content of [
      '{',
      JSON.stringify({ format: 2, backgrounds: {} }),
      JSON.stringify({ format: 1, backgrounds: { nope: 'bg.jpg' } }),
      JSON.stringify({ format: 1, backgrounds: { ['a'.repeat(32)]: '../bg.jpg' } }),
    ]) {
      await writeFile(stableBackgroundsPath(cacheDir), content);
      expect((await readBackgroundCache(cacheDir)).size).toBe(0);
    }
  });
});
