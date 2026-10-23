// End-to-end export of a real replay (local data): the first stable replay of the r1 set and its
// beatmap set (read from the stable Songs folder, packed into an .osz in the test's own folder)
// are imported, and a short segment with a player card and the results is exported at 1080p60,
// with the built-in encoder and with ffmpeg, then once more with motion blur. The files are
// checked with ffprobe, and a few frames are written as PNGs to `test-results/e2e/export-real`
// (`ORD_EXPORT_FRAMES_DIR` names another folder) to be looked at.
import { readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_TRANSITION } from '@ord/core';
import type { ExportJob, ExportQueueItem, ReplayInfo } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import type { ZipEntry } from '../test-support/archives.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import {
  difficultyKey,
  extractFrame,
  invoke,
  probe,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

/** Exports of a few hundred 1080p frames on a software renderer take minutes. */
const TIMEOUT = 900_000;

const framesDir = process.env.ORD_EXPORT_FRAMES_DIR
  ? path.resolve(process.env.ORD_EXPORT_FRAMES_DIR)
  : path.join(screenshotDir, 'export-real');

interface ManifestReplay {
  replayFile: string;
  client: string;
  osuPath: string;
}

/** Every file of a folder and its subfolders, for an .osz. */
async function folderEntries(folder: string, prefix = ''): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    const name = prefix + entry.name;
    if (entry.isDirectory()) entries.push(...(await folderEntries(file, `${name}/`)));
    else if (entry.isFile()) entries.push({ name, data: await readFile(file), deflate: true });
  }
  return entries;
}

describeWithLocalData(
  'Exporting a real replay (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let launched: LaunchedApp;
    let page: Page;
    let render: { log: string[]; errors: string[] };
    let job: ExportJob;
    let videos: string;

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
      const picked = path.join(launched.tempDir, 'picked');
      await mkdir(picked, { recursive: true });
      const osz = path.join(picked, 'set.osz');
      await writeFile(osz, makeZip(await folderEntries(path.dirname(beatmapFile))));
      const osr = path.join(picked, 'play.osr');
      await writeFile(
        osr,
        await readFile(path.join(path.dirname(manifestFile), chosen.replayFile)),
      );
      await answerImportDialog(launched.app, [osz, osr]);
      await page.waitForSelector('#beatmap-sets[data-state="ready"]');
      await page.click('#import-button');
      await page.click('[data-item="import-files"]');
      await page.waitForSelector('#beatmap-sets[data-count="1"]');

      const beatmap = await difficultyKey(page, path.basename(beatmapFile));
      const replays = await invoke<ReplayInfo[]>(page, 'library.listReplays', {
        beatmapMd5: beatmap.md5,
      });
      const replay = replays[0];
      if (!replay) throw new Error('The replay was not imported');
      videos = path.join(launched.tempDir, 'out');
      job = sampleExportJob();
      job.source = { kind: 'replay', replayId: replay.id, beatmap };
      job.look.skinId = 'builtin:clean';
      // 12 s of the play, from 20 s in, between a player card and the results.
      job.program = {
        ...job.program,
        segments: [{ start: 20_000, end: 32_000, transition: { ...DEFAULT_TRANSITION } }],
        intro: {
          ...job.program.intro,
          playerCard: { enabled: true, durationMs: 3000 },
          beatmapCard: { enabled: false, durationMs: 3000 },
        },
        outro: { ...job.program.outro, results: { enabled: true, durationMs: 3000 } },
      };
      job.video = { ...job.video, width: 1920, height: 1080, fps: 60 };
      job.output = { folder: videos, fileNameTemplate: 'real' };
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
              copy.program = {
                ...copy.program,
                segments: [{ ...copy.program.segments[0]!, start: 24_000, end: 27_000 }],
                intro: { ...copy.program.intro, playerCard: { enabled: false, durationMs: 3000 } },
                outro: { ...copy.program.outro, results: { enabled: false, durationMs: 3000 } },
              };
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
