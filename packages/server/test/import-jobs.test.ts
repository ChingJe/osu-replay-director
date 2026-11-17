import { appendFile, readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import type { FfmpegInfo, ImportDone, ImportProgress } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sha256Hex } from '../../../test-support/layout-preset-archives.ts';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { diskName, requireSpace, sizeText } from '../src/media/disk-space.ts';
import { ImportJobs, remainingFor } from '../src/media/import-jobs.ts';
import type { ImportRequest } from '../src/media/import-jobs.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { Lane } from '../src/media/lane.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const NO_FFMPEG: FfmpegInfo = {
  found: false,
  path: null,
  userChosen: false,
  version: null,
  encoders: [],
  aac: false,
  media: NO_FFMPEG_MEDIA,
};

let root: string;
let folder: string;
let progress: ImportProgress[];
let done: ImportDone[];

/** What a job takes besides the file: the choices of a conversion, with their defaults. */
const COPY: Omit<ImportRequest, 'file'> = {
  store: 'copy',
  quality: 'balanced',
  size: 'full',
  sounds: { tracks: [], mix: false },
};

function setup(freeSpace?: (folder: string) => Promise<number | null>) {
  const assets = new AssetLibrary({ folder: () => folder, inUse: async () => [] });
  const jobs = new ImportJobs({
    assets,
    folder: () => folder,
    inspector: inProcessChecks,
    ffmpeg: { status: async () => NO_FFMPEG, testEncoders: async () => NO_FFMPEG },
    progress: (entry) => progress.push(entry),
    done: (entry) => done.push(entry),
    ...(freeSpace === undefined ? {} : { freeSpace }),
  });
  return { assets, jobs };
}

async function video(name: string, size = 20): Promise<{ file: string; bytes: Uint8Array }> {
  const bytes = makeMp4({ samples: [{ size, duration: 40, key: true }] });
  const file = path.join(root, name);
  await writeFile(file, bytes);
  return { file, bytes };
}

async function folderEntries(): Promise<string[]> {
  return (await readdir(folder).catch(() => []))
    .filter((name) => name !== 'names.json' && name !== 'media.json')
    .sort();
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  progress = [];
  done = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('import jobs', () => {
  it('copies a video into the library and reports each stage and the end', async () => {
    const { jobs } = setup();
    const { file, bytes } = await video('clip.mp4');
    const id = jobs.start({ file, ...COPY });
    expect(jobs.running).toBe(1);
    await jobs.idle();
    expect(jobs.running).toBe(0);
    expect(done).toEqual([
      {
        jobId: id,
        error: null,
        asset: {
          sha256: sha256Hex(bytes),
          type: 'mp4',
          name: 'clip.mp4',
          bytes: bytes.length,
          durationMs: 40,
          lastUsedMs: expect.any(Number),
          sounds: { tracks: [], mix: false },
        },
      },
    ]);
    const stages = progress.map((entry) => entry.stage);
    expect(stages[0]).toBe('queued');
    expect(stages).toContain('copying');
    expect(stages.at(-1)).toBe('indexing');
    expect(progress.every((entry) => entry.jobId === id)).toBe(true);
    expect(await folderEntries()).toEqual([`${sha256Hex(bytes)}.mp4`]);
  });

  it('keeps the file once when the same one is imported twice', async () => {
    const { jobs } = setup();
    const { file, bytes } = await video('clip.mp4');
    jobs.start({ file, ...COPY });
    jobs.start({ file, ...COPY });
    await jobs.idle();
    expect(done.map((entry) => entry.asset?.sha256)).toEqual([sha256Hex(bytes), sha256Hex(bytes)]);
    expect(await folderEntries()).toEqual([`${sha256Hex(bytes)}.mp4`]);
  });

  it('links a beatmap video under the beatmap’s name, once however often it is imported', async () => {
    const { jobs, assets } = setup();
    const { file } = await video('0123abcd.mp4');
    // A file changed a moment ago is taken as still being written, and not linked.
    await utimes(file, new Date('2020-01-01'), new Date('2020-01-01'));
    const beatmapVideo = { title: 'Artist - Title [Hard]', source: 'lazer' } as const;
    jobs.start({ file, ...COPY, store: 'link', beatmapVideo });
    await jobs.idle();
    jobs.start({ file, ...COPY, store: 'link', beatmapVideo });
    await jobs.idle();
    const [first, second] = done.map((entry) => entry.asset);
    expect(first).toMatchObject({ name: 'Artist - Title [Hard]', linked: true, beatmapVideo });
    expect(second?.sha256).toBe(first?.sha256);
    expect(await assets.list()).toHaveLength(1);
    // Nothing was copied into the library.
    expect(await folderEntries()).toEqual([]);
  });

  it('leaves a link the user made by hand as it is when the beatmap video is imported later', async () => {
    const { jobs } = setup();
    const { file } = await video('mine.mp4');
    await utimes(file, new Date('2020-01-01'), new Date('2020-01-01'));
    jobs.start({ file, ...COPY, store: 'link' });
    await jobs.idle();
    jobs.start({
      file,
      ...COPY,
      store: 'link',
      beatmapVideo: { title: 'Artist - Title [Hard]', source: 'stable' },
    });
    await jobs.idle();
    expect(done[1]?.asset).toMatchObject({ name: 'mine.mp4', linked: true });
    expect(done[1]?.asset?.beatmapVideo).toBeUndefined();
  });

  it('ends a file that is not media with the reason', async () => {
    const { jobs } = setup();
    const file = path.join(root, 'notes.mp4');
    await writeFile(file, 'not a movie at all');
    jobs.start({ file, ...COPY });
    await jobs.idle();
    expect(done[0]).toMatchObject({ asset: null, error: { code: 'UNSUPPORTED_TYPE' } });
    expect(await folderEntries()).toEqual([]);
  });

  it('fails a file that is not there', async () => {
    const { jobs } = setup();
    jobs.start({ file: path.join(root, 'missing.mp4'), ...COPY });
    await jobs.idle();
    expect(done[0]).toMatchObject({ asset: null, error: { code: 'NOT_FOUND' } });
  });

  it('takes the files in the order they were started, one at a time', async () => {
    const { jobs } = setup();
    const first = await video('a.mp4', 20);
    const second = await video('b.mp4', 30);
    const a = jobs.start({ file: first.file, ...COPY });
    const b = jobs.start({ file: second.file, ...COPY });
    await jobs.idle();
    expect(done.map((entry) => entry.jobId)).toEqual([a, b]);
    // While the first is copied the second only waits.
    const firstCopy = progress.findIndex((entry) => entry.jobId === a && entry.stage === 'copying');
    const secondCopy = progress.findIndex(
      (entry) => entry.jobId === b && entry.stage === 'copying',
    );
    expect(firstCopy).toBeGreaterThan(-1);
    expect(secondCopy).toBeGreaterThan(firstCopy);
  });

  it('cancels a copy under way and leaves nothing in the library', async () => {
    const { jobs } = setup();
    const file = path.join(root, 'big.mp4');
    await writeFile(
      file,
      makeMp4({ samples: [{ size: 4 * 1024 * 1024, duration: 40, key: true }] }),
    );
    const id = jobs.start({ file, ...COPY });
    // The first report of the copy comes after the first megabyte.
    const copying = new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (progress.some((entry) => entry.stage === 'copying')) {
          clearInterval(timer);
          resolve();
        }
      }, 1);
    });
    await copying;
    expect(jobs.cancel(id)).toBe(true);
    await jobs.idle();
    expect(done).toEqual([
      {
        jobId: id,
        asset: null,
        error: { code: 'CANCELLED', message: 'The import was cancelled.' },
      },
    ]);
    expect(await folderEntries()).toEqual([]);
    expect(jobs.cancel(id)).toBe(false);
  });

  it('cancels a job that is still waiting for its turn without touching the one before it', async () => {
    const { jobs } = setup();
    const first = await video('a.mp4');
    const second = await video('b.mp4', 30);
    const a = jobs.start({ file: first.file, ...COPY });
    const b = jobs.start({ file: second.file, ...COPY });
    jobs.cancel(b);
    await jobs.idle();
    expect(done.find((entry) => entry.jobId === a)?.asset).not.toBeNull();
    expect(done.find((entry) => entry.jobId === b)).toMatchObject({
      asset: null,
      error: { code: 'CANCELLED' },
    });
    expect(await folderEntries()).toEqual([`${sha256Hex(first.bytes)}.mp4`]);
  });

  it('fails a copy whose original changed while it was copied', async () => {
    const { jobs } = setup();
    const file = path.join(root, 'growing.mp4');
    await writeFile(
      file,
      makeMp4({ samples: [{ size: 3 * 1024 * 1024, duration: 40, key: true }] }),
    );
    jobs.start({ file, ...COPY });
    const grew = new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (progress.some((entry) => entry.stage === 'copying')) {
          clearInterval(timer);
          void appendFile(file, 'more').then(() => resolve());
        }
      }, 1);
    });
    await grew;
    await jobs.idle();
    expect(done[0]).toMatchObject({ asset: null, error: { code: 'IN_USE' } });
    expect(await folderEntries()).toEqual([]);
  });

  it('says which disk is short of room and by how much before copying anything', async () => {
    const { jobs } = setup(async () => 1024 * 1024);
    const { file } = await video('clip.mp4');
    jobs.start({ file, ...COPY });
    await jobs.idle();
    expect(done[0]).toMatchObject({ asset: null, error: { code: 'NO_SPACE' } });
    expect(done[0]?.error?.message).toMatch(
      /^Not enough space on .* \(needs 100 MB, 1\.0 MB free\)\.$/,
    );
    expect(await folderEntries()).toEqual([]);
  });

  it('refuses a sound track the file does not have', async () => {
    const { jobs } = setup();
    const { file } = await video('clip.mp4');
    jobs.start({ file, ...COPY, sounds: { tracks: [0], mix: false } });
    await jobs.idle();
    expect(done[0]).toMatchObject({ asset: null, error: { code: 'BAD_REQUEST' } });
    expect(await folderEntries()).toEqual([]);
  });

  it('cancels every job when it closes, and takes no more', async () => {
    const { jobs } = setup();
    const first = await video('a.mp4');
    const a = jobs.start({ file: first.file, ...COPY });
    await jobs.close();
    expect(jobs.running).toBe(0);
    expect(done.find((entry) => entry.jobId === a)).toBeDefined();
    const b = jobs.start({ file: first.file, ...COPY });
    await jobs.idle();
    expect(done.find((entry) => entry.jobId === b)).toMatchObject({
      error: { code: 'CANCELLED' },
    });
  });
});

describe('a file on a network share', () => {
  it('is refused as a link, before anything is read of it, and a copy is left to the usual checks', async () => {
    const { assets, jobs } = setup();
    for (const file of [
      '\\\\host\\share\\a.mp4',
      '//host/share/a.mp4',
      '\\\\?\\UNC\\host\\share\\a.mp4',
    ]) {
      const id = jobs.start({ file, ...COPY, store: 'link' });
      await jobs.idle();
      expect(done.find((entry) => entry.jobId === id)).toMatchObject({
        asset: null,
        error: { code: 'BAD_REQUEST' },
      });
    }
    expect(await assets.links.links()).toEqual(new Map());
    // A copy of such a file is not refused for being there (this one is not: it is simply missing).
    const copy = jobs.start({ file: '\\\\host\\share\\a.mp4', ...COPY });
    await jobs.idle();
    expect(done.find((entry) => entry.jobId === copy)?.error?.code).toBe('NOT_FOUND');
  });
});

describe('disk space', () => {
  it('names a drive letter on Windows paths and says sizes for people', () => {
    expect(diskName('D:\\Library\\assets')).toBe('D:');
    expect(diskName('/home/me/library')).toBe('the disk of the library');
    expect(sizeText(8.6 * 1024 ** 3)).toBe('8.6 GB');
    expect(sizeText(512)).toBe('512 bytes');
  });

  it('asks for the size and the margin, and lets a disk that cannot be asked pass', async () => {
    const GB = 1024 ** 3;
    await expect(requireSpace('/lib', GB, async () => 3 * GB)).resolves.toBeUndefined();
    await expect(requireSpace('/lib', GB, async () => null)).resolves.toBeUndefined();
    // 5 % of 20 GB is 1 GB: 21 GB are needed.
    await expect(requireSpace('/lib', 20 * GB, async () => 18 * GB)).rejects.toMatchObject({
      code: 'NO_SPACE',
      message: expect.stringContaining('needs 21 GB, 18 GB free'),
    });
    await expect(requireSpace('/lib', 20 * GB, async () => 21 * GB)).resolves.toBeUndefined();
  });
});

describe('the time left', () => {
  it('is told once enough is done and enough time has passed', () => {
    expect(remainingFor(null, 5000)).toBeNull();
    expect(remainingFor(0.01, 5000)).toBeNull();
    expect(remainingFor(0.5, 500)).toBeNull();
    expect(remainingFor(0.5, 10_000)).toBe(10_000);
    expect(remainingFor(1, 10_000)).toBe(0);
  });
});

describe('a lane', () => {
  it('runs tasks one at a time in order and lets a cancelled one leave the line', async () => {
    const lane = new Lane();
    const order: string[] = [];
    let release: () => void = () => {};
    const first = lane.run(
      () =>
        new Promise<void>((resolve) => {
          release = () => {
            order.push('first');
            resolve();
          };
        }),
    );
    const controller = new AbortController();
    const second = lane.run(async () => order.push('second'), controller.signal);
    const third = lane.run(async () => order.push('third'));
    controller.abort();
    await expect(second).rejects.toMatchObject({ code: 'CANCELLED' });
    release();
    await first;
    await third;
    expect(order).toEqual(['first', 'third']);
    // A signal that is aborted already never enters.
    await expect(lane.run(async () => 1, controller.signal)).rejects.toMatchObject({
      code: 'CANCELLED',
    });
  });
});
