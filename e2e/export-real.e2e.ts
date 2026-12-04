// End-to-end export of a real replay (local data): the first stable replay of the r1 set and its
// beatmap set (read from the stable Songs folder, packed into an .osz in the test's own folder)
// are imported, and a short segment with a player card and the results is exported at 1080p60,
// with the built-in encoder and with ffmpeg (the two must draw the same pixels in every frame),
// then once more with motion blur. The files are
// checked with ffprobe, and a few frames are written as PNGs to `test-results/e2e/export-real`
// (`ORD_EXPORT_FRAMES_DIR` names another folder) to be looked at.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { clockRate } from '@ord/core';
import { editTimelineOf, longPlayFacts } from './edit-timeline.ts';
import type { ExportJob, ExportQueueItem } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sampleExportJob } from '../test-support/export-job.ts';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import {
  drawnFrameHashes,
  exportFramesDir,
  extractFrame,
  importRealPlays,
  probe,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { DEFAULT_PROGRAM_SETTINGS } from '../test-support/program-settings.ts';
import type { ProgramSettings } from '../test-support/program-settings.ts';

/** Exports of a few hundred 1080p frames on a software renderer take minutes. */
const TIMEOUT = 900_000;

const framesDir = exportFramesDir('export-real');

interface ManifestReplay {
  replayFile: string;
  client: string;
  osuPath: string;
}

describeWithLocalData(
  'Exporting a real replay (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let launched: LaunchedApp;
    let page: Page;
    let render: { log: string[]; errors: string[] };
    let job: ExportJob;
    /** The program the job's time line was made from. */
    let program: ProgramSettings;
    let videos: string;
    /** The pixels drawn by the export with the built-in encoder, frame by frame. */
    let builtInDrawn: string[] = [];
    /** The first export, with the built-in encoder: the repeat test's first file. */
    let builtInItem: ExportQueueItem | undefined;

    beforeAll(async () => {
      const manifestFile = localPath(LOCAL_FILES.replaySetR1Manifest);
      const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
        replays: ManifestReplay[];
      };
      const chosen = manifest.replays.find((replay) => replay.client === 'stable');
      if (!chosen) throw new Error('The r1 set has no stable replay');
      const songs = path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
      const beatmapFile = path.join(songs, chosen.osuPath);

      launched = await launchApp();
      page = launched.page;
      render = watchRenderWindow(launched);
      const [imported] = await importRealPlays(launched, [
        { replayFile: path.join(path.dirname(manifestFile), chosen.replayFile), beatmapFile },
      ]);
      const { beatmap, replay } = imported!;
      videos = path.join(launched.tempDir, 'out');
      job = sampleExportJob();
      job.source = {
        kind: 'replay',
        replayId: replay.id,
        beatmap,
        utcOffset: null,
        skipIntro: true,
      };
      // 12 s of the play, from 20 s in, between a player card and the results.
      program = {
        ...DEFAULT_PROGRAM_SETTINGS,
        segments: [{ start: 20_000, end: 32_000 }],
        intro: {
          ...DEFAULT_PROGRAM_SETTINGS.intro,
          playerCard: { enabled: true, durationMs: 3000 },
          beatmapCard: { enabled: false, durationMs: 3000 },
        },
        outro: { ...DEFAULT_PROGRAM_SETTINGS.outro, results: { enabled: true, durationMs: 3000 } },
      };
      job.video = { ...job.video, width: 1920, height: 1080, fps: 60 };
      // The play is taken to be long: the time line keeps the part the program names.
      job.timeline = editTimelineOf(program, job, longPlayFacts(clockRate(replay.mods)));
      job.output = { folder: videos, fileNameTemplate: 'real', range: null };
    }, TIMEOUT);

    afterAll(async () => {
      await launched?.close();
    });

    function variant(change: (copy: ExportJob) => void): ExportJob {
      const copy = structuredClone(job);
      change(copy);
      return copy;
    }

    /** Checks a finished 1080p60 export and writes the frames at `seconds` as PNGs. */
    async function check(item: ExportQueueItem, name: string, seconds: number[]): Promise<void> {
      expect(item.error).toBeNull();
      const file = videoFile(videos, item);
      const probed = probe(file);
      const frames = item.progress?.frames ?? 0;
      expect(probed.video).toMatchObject({ width: 1920, height: 1080, frames });
      expect(probed.audio).toMatchObject({ sampleRate: 48_000, channels: 2 });
      expect(probed.durationSeconds).toBeCloseTo(frames / 60, 0);
      await mkdir(framesDir, { recursive: true });
      for (const at of seconds) extractFrame(file, at, path.join(framesDir, `${name}-${at}s.png`));
      console.info(
        `${name}: ${frames} frames, ${item.progress?.renderFps?.toFixed(1)} fps at the end, ` +
          `${((item.finishedAt! - item.startedAt!) / 1000).toFixed(1)} s in all`,
      );
    }

    describeWithFfmpeg('the real replay', () => {
      it(
        'exports it with the built-in encoder',
        async () => {
          const item = await runExport(
            page,
            variant((copy) => (copy.output.fileNameTemplate = 'webcodecs')),
          );
          await check(item, 'webcodecs', [1, 4, 6, 9, 13]);
          builtInItem = item;
          builtInDrawn = await drawnFrameHashes(page, item);
          expect(builtInDrawn.length).toBe(item.progress?.frames);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );

      it(
        'exports the same project twice to files with the same encoded streams',
        async () => {
          // The first test's file is the first of the two: the same job but for the file's name.
          const first = builtInItem;
          if (first === undefined) throw new Error('The first test did not export a file');
          const second = await runExport(
            page,
            variant((copy) => (copy.output.fileNameTemplate = 'repeat-b')),
          );
          expect(first.error).toBeNull();
          expect(second.error).toBeNull();
          const a = readFileSync(videoFile(videos, first));
          const b = readFileSync(videoFile(videos, second));
          // The container stamps its creation time, which is the one thing allowed to differ.
          const differing =
            a.length === b.length ? a.filter((byte, i) => byte !== b[i]).length : -1;
          console.info(`repeat exports: ${a.length} and ${b.length} bytes, ${differing} differ`);
          // The encoded video and audio packets, byte for byte (`-c copy` hashes them untouched).
          const streams = (item: ExportQueueItem): string[] =>
            ['v', 'a'].map(
              (kind) =>
                spawnSync(
                  FFMPEG,
                  [
                    '-v',
                    'error',
                    '-i',
                    videoFile(videos, item),
                    '-map',
                    `0:${kind}`,
                    '-c',
                    'copy',
                  ].concat(['-f', 'md5', '-']),
                  { encoding: 'utf8', windowsHide: true },
                ).stdout,
            );
          const [video, audio] = streams(first);
          expect(video).toMatch(/^MD5=[0-9a-f]{32}/);
          expect(audio).toMatch(/^MD5=[0-9a-f]{32}/);
          expect(streams(second)).toEqual([video, audio]);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );

      it(
        'exports it with ffmpeg',
        async () => {
          const item = await runExport(
            page,
            variant((copy) => {
              copy.output.fileNameTemplate = 'ffmpeg';
              copy.video.encoder = { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 256_000 };
            }),
          );
          await check(item, 'ffmpeg', [6]);
          // The frames were packed as YUV on the GPU (rgba is only the fallback).
          expect(render.log).toContainEqual(
            expect.stringContaining('ffmpeg encoder: frames as yuv420p,'),
          );
          // The same job, another encoder: the same pictures, pixel for pixel, in every frame.
          const drawn = await drawnFrameHashes(page, item);
          expect(builtInDrawn.length).toBe(item.progress?.frames);
          expect(drawn).toEqual(builtInDrawn);
          expect(new Set(drawn).size).toBeGreaterThan(drawn.length / 2);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );

      it(
        'draws the same on the rgba route and on the YUV route, after decoding',
        async () => {
          const short = (name: string): ExportJob =>
            variant((copy) => {
              copy.output.fileNameTemplate = name;
              copy.video.encoder = { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 256_000 };
              copy.timeline = editTimelineOf(
                {
                  ...program,
                  segments: [{ ...program.segments[0]!, start: 24_000, end: 27_000 }],
                  intro: { ...program.intro, playerCard: { enabled: false, durationMs: 3000 } },
                  outro: { ...program.outro, results: { enabled: false, durationMs: 3000 } },
                },
                copy,
                longPlayFacts(copy.timeline.clockRate),
              );
            });
          // The page keeps this where the render window reads it (see `testWantsRgbaFrames`).
          const forceRgba = (on: boolean) =>
            page.evaluate(
              (value) => localStorage.setItem('ordTestRgbaFrames', value),
              on ? '1' : '0',
            );
          render.log.splice(0);
          await forceRgba(true);
          const viaRgba = await runExport(page, short('route-rgba'));
          expect(render.log).toContainEqual(
            expect.stringContaining('ffmpeg encoder: frames as rgba,'),
          );
          render.log.splice(0);
          await forceRgba(false);
          const viaYuv = await runExport(page, short('route-yuv'));
          expect(render.log).toContainEqual(
            expect.stringContaining('ffmpeg encoder: frames as yuv420p,'),
          );
          expect(viaRgba.error).toBeNull();
          expect(viaYuv.error).toBeNull();
          // Every decoded frame of the one against the other: the same picture to within the
          // rounding of the colour conversion (a level or so), whichever route it came by.
          const compared = spawnSync(
            FFMPEG,
            [
              ...[
                '-hide_banner',
                '-i',
                videoFile(videos, viaRgba),
                '-i',
                videoFile(videos, viaYuv),
              ],
              ...['-lavfi', 'psnr', '-f', 'null', '-'],
            ],
            { encoding: 'utf8', windowsHide: true },
          );
          const average = /average:(\d+(?:\.\d+)?|inf)/.exec(compared.stderr)?.[1];
          console.info(
            `rgba route vs YUV route, decoded: PSNR ${compared.stderr.match(/PSNR[^\n]*/)?.[0]}`,
          );
          expect(average, compared.stderr).toBeDefined();
          expect(average === 'inf' || Number(average) > 45).toBe(true);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );

      it(
        'exports it with motion blur',
        async () => {
          const item = await runExport(
            page,
            variant((copy) => {
              copy.output.fileNameTemplate = 'blur';
              copy.video.motionBlur = { enabled: true, frames: 8, shutter: 1 };
              copy.timeline = editTimelineOf(
                {
                  ...program,
                  segments: [{ ...program.segments[0]!, start: 24_000, end: 27_000 }],
                  intro: { ...program.intro, playerCard: { enabled: false, durationMs: 3000 } },
                  outro: { ...program.outro, results: { enabled: false, durationMs: 3000 } },
                },
                copy,
                longPlayFacts(copy.timeline.clockRate),
              );
            }),
          );
          await check(item, 'blur', [1]);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );
    });
  },
);
