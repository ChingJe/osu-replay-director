/** A converted copy plays its sound and first picture where ffmpeg plays them in the original. */

import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ImportDone } from '@ord/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import {
  ffmpegMarks,
  ffmpegPictureStart,
  ffmpegStart,
  markedSoundInput,
} from '../../../test-support/sound-marks.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { createFfmpegService } from '../src/ffmpeg/detect.ts';
import { ImportJobs } from '../src/media/import-jobs.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const HEVC = ['-c:v', 'libx265', '-tag:v', 'hvc1', '-x265-params', 'log-level=error'];
/** 15 pictures a second for the first second, then 30: a copy is made at one rate. */
const VARIABLE = ['-vf', 'select=gte(t\\,1)+not(mod(n\\,2))', '-fps_mode', 'passthrough'];
const PICTURE = ['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=30:duration=4'];

let root: string;
let folder: string;

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  await mkdir(folder, { recursive: true });
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** Converts `file` into the library and answers the path of the copy. */
async function converted(file: string): Promise<string> {
  const settingsFile = path.join(root, 'ffmpeg.json');
  await writeFile(settingsFile, JSON.stringify({ path: FFMPEG }));
  const done: ImportDone[] = [];
  const jobs = new ImportJobs({
    assets: new AssetLibrary({
      folder: () => folder,
      inUse: async () => [],
      media: inProcessChecks,
    }),
    folder: () => folder,
    inspector: inProcessChecks,
    ffmpeg: createFfmpegService({ settingsFile }),
    progress: () => {},
    done: (entry) => done.push(entry),
  });
  jobs.start({
    file,
    store: 'copy',
    quality: 'efficient',
    size: 'full',
    sounds: { tracks: [0], mix: false },
  });
  await jobs.idle();
  const asset = done.at(-1)?.asset;
  if (!asset?.converted) throw new Error(`${path.basename(file)} was not converted`);
  return path.join(folder, `${asset.sha256}.${asset.type}`);
}

function made(name: string, args: readonly string[], picture = true): string {
  const file = path.join(root, name);
  const maps = picture ? ['-map', '0:v', '-map', '1:a'] : ['-map', '0:a'];
  const inputs = [...(picture ? PICTURE : []), ...markedSoundInput(4)];
  const result = spawnSync(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, ...maps, ...args, file],
    { encoding: 'utf8', windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed making ${name}: ${result.stderr}`);
  return file;
}

/** How many pictures the first video track of `file` has. */
function pictures(file: string): number {
  const result = spawnSync(
    FFPROBE,
    [
      ...['-v', 'error', '-select_streams', 'v:0', '-count_packets'],
      ...['-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file],
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  return Number.parseInt(result.stdout, 10);
}

const within = (got: readonly number[], wanted: readonly number[]): void => {
  for (const [i, time] of got.entries()) expect(Math.abs(time - wanted[i]!)).toBeLessThan(0.0005);
};

describeWithFfmpeg('the times of a converted copy', () => {
  it.each([
    ['HEVC and AAC in Matroska', 'aac.mkv', [...HEVC, '-c:a', 'aac']],
    ['HEVC and Opus in Matroska', 'opus.mkv', [...HEVC, '-c:a', 'libopus']],
    ['H.264 and AC-3 in Matroska', 'ac3.mkv', ['-c:v', 'libx264', '-c:a', 'ac3']],
    [
      'H.264 at a changing frame rate and AAC in Matroska',
      'variable.mkv',
      [...VARIABLE, '-c:v', 'libx264', '-c:a', 'aac'],
    ],
  ])(
    'keeps those of the original for %s',
    async (_name, name, args) => {
      const file = made(name, args);
      const copy = await converted(file);
      within(ffmpegMarks(copy), ffmpegMarks(file));
      expect(Math.abs(ffmpegPictureStart(copy)! - ffmpegPictureStart(file)!)).toBeLessThan(0.0005);
    },
    60_000,
  );

  it.each([
    ['at a constant frame rate', 'late.mkv', [...HEVC, '-c:a', 'aac'], 0.0005],
    // A changing rate is made constant: the pictures are put on frames of the copy's rate.
    [
      'at a changing frame rate, adding no pictures',
      'late-variable.mkv',
      [...VARIABLE, ...HEVC, '-c:a', 'aac'],
      1 / 30,
    ],
  ])(
    'starts a copy at 0 when the original starts long after it, %s, the sound moved by as much',
    async (_name, name, args, picture) => {
      const file = made(name, [...args, '-output_ts_offset', '600']);
      const start = ffmpegStart(file);
      expect(start).toBeGreaterThan(599);
      const copy = await converted(file);
      expect(ffmpegStart(copy)).toBeLessThan(0.05);
      expect(Math.abs(pictures(copy) - pictures(file))).toBeLessThanOrEqual(2);
      expect(
        Math.abs(ffmpegPictureStart(copy)! - (ffmpegPictureStart(file)! - start)),
      ).toBeLessThan(picture);
      within(
        ffmpegMarks(copy),
        ffmpegMarks(file, start).map((time) => time - start),
      );
    },
    120_000,
  );

  it('keeps those of a sound alone in Matroska', async () => {
    const file = made('ac3.mka', ['-c:a', 'ac3'], false);
    within(ffmpegMarks(await converted(file)), ffmpegMarks(file));
  }, 60_000);

  it('starts a copy of a sound alone at 0 when the original starts later', async () => {
    const file = made('late.mka', ['-c:a', 'ac3', '-output_ts_offset', '5'], false);
    const start = ffmpegStart(file);
    expect(start).toBeGreaterThan(4.9);
    const copy = await converted(file);
    expect(ffmpegStart(copy)).toBeLessThan(0.05);
    within(
      ffmpegMarks(copy),
      ffmpegMarks(file, start).map((time) => time - start),
    );
  }, 60_000);

  it('starts an MPEG-TS file at its first time, its sound moved by as much', async () => {
    const file = made('aac.ts', ['-c:v', 'libx264', '-c:a', 'aac']);
    const start = ffmpegStart(file);
    expect(start).toBeGreaterThan(1);
    const copy = await converted(file);
    within(
      ffmpegMarks(copy),
      ffmpegMarks(file, start).map((time) => time - start),
    );
    // The encoder puts the first picture on a frame of the copy's rate.
    expect(Math.abs(ffmpegPictureStart(copy)! - (ffmpegPictureStart(file)! - start))).toBeLessThan(
      1 / 30,
    );
  }, 60_000);
});
