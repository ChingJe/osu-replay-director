/** A converted copy plays its sound and first picture where ffmpeg plays them in the original. */

import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ImportDone, SoundChoice } from '@ord/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { pictureStamps, stampedPictureInput } from '../../../test-support/picture-stamps.ts';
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
/**
 * ffmpeg's MP4 writer puts the silence before a track in whole milliseconds (its movie time
 * scale); at 44.1 kHz the 1,024 samples of the first AAC frame are no whole number of them.
 */
const MP4_SILENCE = 0.0015;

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

/** Converts `file` into the library, with the sound tracks `sounds`, and answers the path of the copy. */
async function converted(
  file: string,
  sounds: SoundChoice = { tracks: [0], mix: false },
): Promise<string> {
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
    sounds,
  });
  await jobs.idle();
  const asset = done.at(-1)?.asset;
  if (!asset?.converted) throw new Error(`${path.basename(file)} was not converted`);
  return path.join(folder, `${asset.sha256}.${asset.type}`);
}

/** Runs ffmpeg with `args` (inputs, maps, codecs) to write the file `name` of the test's folder. */
function ffmpegMade(name: string, args: readonly string[]): string {
  const file = path.join(root, name);
  const result = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args, file], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`ffmpeg failed making ${name}: ${result.stderr}`);
  return file;
}

function made(name: string, args: readonly string[], picture = true): string {
  const maps = picture ? ['-map', '0:v', '-map', '1:a'] : ['-map', '0:a'];
  const inputs = [...(picture ? PICTURE : []), ...markedSoundInput(4)];
  return ffmpegMade(name, [...inputs, ...maps, ...args]);
}

/** The size of the first picture track of `file` as it is stored. */
function storedSize(file: string): string {
  const result = spawnSync(
    FFPROBE,
    [
      ...['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height'],
      ...['-of', 'csv=p=0:s=x', file],
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  return result.stdout.trim();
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

/** Where the last picture of `file` stops and how long it is stored to play, seconds. */
function pictureEnd(file: string): { end: number; frame: number } {
  const result = spawnSync(
    FFPROBE,
    [
      ...['-v', 'error', '-select_streams', 'v:0'],
      ...['-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', file],
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  const last = result.stdout
    .split(/\r?\n/)
    .map((line) => line.split(',').map((value) => Number.parseFloat(value)))
    .filter(([time]) => Number.isFinite(time))
    .sort((a, b) => a[0]! - b[0]!)
    .at(-1)!;
  return { end: last[0]! + last[1]!, frame: last[1]! };
}

/** How many seconds of sound the first sound track of `file` stores, an edit list's skip included. */
function storedSoundSeconds(file: string): number {
  const result = spawnSync(
    FFPROBE,
    [
      ...['-v', 'error', '-ignore_editlist', '1', '-select_streams', 'a:0'],
      ...['-show_entries', 'packet=duration_time', '-of', 'csv=p=0', file],
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  return result.stdout
    .split(/\r?\n/)
    .map((line) => Number.parseFloat(line))
    .filter((value) => Number.isFinite(value))
    .reduce((sum, value) => sum + value, 0);
}

/** Where the marks of `file` play from its first picture, seconds. */
function fromPicture(file: string, shift = 0): number[] {
  const picture = ffmpegPictureStart(file)!;
  return ffmpegMarks(file, shift).map((time) => time - picture);
}

/**
 * How much later than in `original` each picture of `copy` first plays against the sound, seconds
 * (the sound's clocks lined up by its first mark).
 */
function pictureLateness(copy: string, original: string): number[] {
  const offset = ffmpegMarks(copy)[0]! - ffmpegMarks(original)[0]!;
  const times = new Map(pictureStamps(original).map(({ time, stamp }) => [stamp, time]));
  const seen = new Set<number>();
  const late: number[] = [];
  for (const { time, stamp } of pictureStamps(copy)) {
    if (seen.has(stamp)) continue;
    seen.add(stamp);
    const before = times.get(stamp);
    if (before === undefined) throw new Error(`picture ${stamp} is not in the original`);
    late.push(time - offset - before);
  }
  return late;
}

const within = (got: readonly number[], wanted: readonly number[], seconds = 0.0005): void => {
  for (const [i, time] of got.entries()) expect(Math.abs(time - wanted[i]!)).toBeLessThan(seconds);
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

  it.each([
    ['30 then 60 a second', 'if(lt(t\\,2)\\,not(mod(n\\,2))\\,1)'],
    ['60 then 30 a second', 'if(lt(t\\,2)\\,1\\,not(mod(n\\,2)))'],
    [
      '30 a second with short runs of 60',
      'not(mod(n\\,2))+between(t\\,0.5\\,0.9)+between(t\\,1.6\\,2)+between(t\\,3\\,3.4)',
    ],
    ['30 a second less one picture in 40', 'not(mod(n\\,2))*lt(mod(n/2\\,40)\\,39)'],
  ])(
    'shows each picture of an MP4 starting at 0 at %s within 14 ms of its time against the sound',
    async (_name, kept) => {
      const file = ffmpegMade(`variable-${kept.length}.mp4`, [
        ...stampedPictureInput(4),
        ...markedSoundInput(4),
        ...['-map', '0:v', '-map', '1:a', '-vf', `select=${kept}`, '-fps_mode', 'passthrough'],
        ...[...HEVC, '-c:a', 'aac'],
      ]);
      expect(ffmpegStart(file)).toBe(0);
      const late = pictureLateness(await converted(file), file);
      expect(late.length).toBeGreaterThan(100);
      expect(Math.max(...late.map(Math.abs))).toBeLessThan(0.014);
    },
    60_000,
  );

  it.each([
    ['10 a second', 'last.mp4', 6, 'not(mod(n\\,if(lt(t\\,3)\\,4\\,12)))', 0],
    ['10 a second in Matroska', 'last.mkv', 6, 'not(mod(n\\,if(lt(t\\,3)\\,4\\,12)))', 0],
    ['5 a second', 'last5.mp4', 8, 'not(mod(n\\,if(lt(t\\,4)\\,10\\,14)))', 0],
    ['1 a second', 'last1.mp4', 16, 'not(mod(n\\,60))+eq(n\\,90)+eq(n\\,950)', 0],
    ['5 a second, long after 0', 'late5.mp4', 8, 'not(mod(n\\,if(lt(t\\,4)\\,10\\,14)))', 600],
  ])(
    'ends a copy of a video at about %s on the last picture, on the frame nearest its time',
    async (_name, name, seconds, kept, shift) => {
      const file = ffmpegMade(name, [
        ...stampedPictureInput(seconds),
        ...markedSoundInput(seconds),
        ...['-map', '0:v', '-map', '1:a', '-vf', `select=${kept}`, '-fps_mode', 'passthrough'],
        ...[...HEVC, '-c:a', 'aac', '-output_ts_offset', String(shift)],
      ]);
      const copy = await converted(file);
      expect(pictureStamps(copy).at(-1)!.stamp).toBe(pictureStamps(file).at(-1)!.stamp);
      // The sound's clocks lined up by its first mark, as above.
      const offset = ffmpegMarks(copy)[0]! - ffmpegMarks(file, ffmpegStart(file))[0]!;
      const over = pictureEnd(copy).end - offset - pictureEnd(file).end;
      // The nearest frame is up to half a frame late, and the picture plays for one.
      expect(over).toBeLessThan(1.5 * pictureEnd(copy).frame);
      within(
        ffmpegMarks(copy),
        ffmpegMarks(file, ffmpegStart(file)).map((time) => time + offset),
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

  it('keeps those of two sound tracks mixed into one, the second starting later', async () => {
    const file = ffmpegMade('two.mkv', [
      ...PICTURE,
      ...markedSoundInput(4),
      ...['-itsoffset', '0.5', ...markedSoundInput(4)],
      ...['-map', '0:v', '-map', '1:a', '-map', '2:a', ...HEVC, '-c:a', 'aac'],
    ]);
    const copy = await converted(file, { tracks: [0, 1], mix: true });
    within(ffmpegMarks(copy), ffmpegMarks(file));
    within(ffmpegMarks(copy, 0.5), ffmpegMarks(file, 0.5, 1));
    expect(Math.abs(ffmpegPictureStart(copy)! - ffmpegPictureStart(file)!)).toBeLessThan(0.0005);
  }, 60_000);

  it.each([
    ['48', []],
    ['44.1', ['-ar', '44100']],
  ])(
    'starts a copy of two %s kHz sound tracks mixed into one at 0 when the original starts later',
    async (rate, sampled) => {
      const file = ffmpegMade(`late-two-${rate}.mkv`, [
        ...PICTURE,
        ...markedSoundInput(4),
        ...['-itsoffset', '0.5', ...markedSoundInput(4)],
        ...['-map', '0:v', '-map', '1:a', '-map', '2:a', ...HEVC, '-c:a', 'aac', ...sampled],
        ...['-output_ts_offset', '600'],
      ]);
      const start = ffmpegStart(file);
      expect(start).toBeGreaterThan(599);
      const copy = await converted(file, { tracks: [0, 1], mix: true });
      expect(ffmpegStart(copy)).toBeLessThan(0.05);
      const moved = (times: readonly number[]) => times.map((time) => time - start);
      within(ffmpegMarks(copy), moved(ffmpegMarks(file, start)));
      within(ffmpegMarks(copy, 0.5), moved(ffmpegMarks(file, start + 0.5, 1)));
      within(fromPicture(copy), fromPicture(file, start), MP4_SILENCE);
      // The tracks are 4 and 4.5 s long: no silence from before the start is stored and skipped.
      expect(storedSoundSeconds(copy)).toBeLessThan(5);
    },
    60_000,
  );

  it('starts a copy of one 44.1 kHz sound track at 0 when the original starts later, the picture as far from it', async () => {
    const file = made('late-44.mkv', [
      ...[...HEVC, '-c:a', 'aac', '-ar', '44100'],
      ...['-output_ts_offset', '600'],
    ]);
    const start = ffmpegStart(file);
    expect(start).toBeGreaterThan(599);
    const copy = await converted(file);
    expect(ffmpegStart(copy)).toBeLessThan(0.05);
    within(
      ffmpegMarks(copy),
      ffmpegMarks(file, start).map((time) => time - start),
      MP4_SILENCE,
    );
    within(fromPicture(copy), fromPicture(file, start), MP4_SILENCE);
  }, 60_000);

  it('keeps those of a turned video, whose copy is stored upright', async () => {
    const flat = made('flat.mkv', [...HEVC, '-pix_fmt', 'yuv420p', '-c:a', 'aac']);
    // The tag is added to a copy of the streams that keeps their times.
    const file = ffmpegMade('turned.mkv', [
      ...['-copyts', '-display_rotation:v:0', '90', '-i', flat, '-c', 'copy'],
    ]);
    expect(ffmpegStart(file)).toBeLessThan(0);
    const copy = await converted(file);
    expect(storedSize(copy)).toBe('90x160');
    within(ffmpegMarks(copy), ffmpegMarks(file));
    expect(Math.abs(ffmpegPictureStart(copy)! - ffmpegPictureStart(file)!)).toBeLessThan(0.0005);
  }, 60_000);

  it.each([
    // ffmpeg's MP4 writer puts the silence before a later sound in whole milliseconds (its movie
    // time scale), which the first AAC frame, 1,024 samples before the sound, does not end on.
    ['the sound', ['-itsoffset', '0.5', ...markedSoundInput(4)], [...PICTURE], 0.001],
    ['the picture', [...markedSoundInput(4)], ['-itsoffset', '0.5', ...PICTURE], 0.0005],
  ])(
    'keeps those of the original where %s starts half a second later',
    async (later, sound, picture, seconds) => {
      const file = ffmpegMade(`${later.slice(4)}-later.mkv`, [
        ...picture,
        ...sound,
        ...['-map', '0:v', '-map', '1:a', ...HEVC, '-c:a', 'aac'],
      ]);
      const shift = later === 'the sound' ? 0.5 : 0;
      const copy = await converted(file);
      within(ffmpegMarks(copy, shift), ffmpegMarks(file, shift), seconds);
      expect(Math.abs(ffmpegPictureStart(copy)! - ffmpegPictureStart(file)!)).toBeLessThan(0.0005);
    },
    60_000,
  );

  it('keeps those of a file cut out of another by copying its streams', async () => {
    const whole = made('whole.mkv', [
      ...['-c:v', 'libx265', '-x265-params', 'log-level=error:keyint=30:min-keyint=30'],
      ...['-c:a', 'aac'],
    ]);
    // Cut at 0.7 s: the picture starts at the key frame before, the sound at 0.7 s.
    const file = ffmpegMade('cut.mkv', ['-ss', '0.7', '-i', whole, '-c', 'copy']);
    const copy = await converted(file);
    within(ffmpegMarks(copy, -0.7), ffmpegMarks(file, -0.7));
    expect(Math.abs(ffmpegPictureStart(copy)! - ffmpegPictureStart(file)!)).toBeLessThan(0.0005);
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
