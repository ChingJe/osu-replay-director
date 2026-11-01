// End-to-end check of a beatmap's own skin elements: a synthetic map ships a magenta
// `hitcircleoverlay.png` (and a green `@2x` one, which osu! never takes from a beatmap's folder).
// The player draws the magenta overlay on its circles, and stops drawing it once "Ignore beatmap
// skin" is on; an export draws it, and leaves it out when its job ignores the beatmap's skin.
// The pictures are written to `test-results/e2e/beatmap-skin` (`ORD_EXPORT_FRAMES_DIR` names
// another folder).
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { editTimelineOf, longPlayFacts } from '../test-support/edit-timeline.ts';
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePng } from '../packages/builtin-skin/src/png.ts';
import { makeZip } from '../test-support/archives.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { difficultyKey, exportFramesDir, runExport, videoFile } from './export-run.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { DEFAULT_PROGRAM_SETTINGS, DEFAULT_TRANSITION } from '../test-support/program-settings.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
/** A time with the first two circles on screen and not yet hit. */
const CIRCLES_TIME = 900;

const framesDir = exportFramesDir('beatmap-skin');

let launched: LaunchedApp;
let page: Page;
let videos: string;

/** A filled disc of `rgb`, `size` pixels wide, as a PNG. */
function disc(size: number, rgb: readonly [number, number, number]): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const centre = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x - centre, y - centre) > size / 2) continue;
      pixels.set([...rgb, 255], (y * size + x) * 4);
    }
  }
  return encodePng(size, size, pixels);
}

/** The pixels of a picture or video frame, as 8-bit RGB, decoded by ffmpeg. */
function rgbPixels(file: string, seconds: number | null): Buffer {
  const seek = seconds === null ? [] : ['-ss', String(seconds)];
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      ...seek,
      '-i',
      file,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${String(result.stderr)}`);
  return result.stdout;
}

/** How many pixels are close to `rgb` (video encoding moves colours a little). */
function countNear(pixels: Buffer, rgb: readonly [number, number, number]): number {
  let count = 0;
  for (let i = 0; i + 2 < pixels.length; i += 3) {
    if (
      Math.abs(pixels[i]! - rgb[0]) < 60 &&
      Math.abs(pixels[i + 1]! - rgb[1]) < 60 &&
      Math.abs(pixels[i + 2]! - rgb[2]) < 60
    ) {
      count++;
    }
  }
  return count;
}

const MAGENTA = [255, 0, 255] as const;
const GREEN = [0, 255, 0] as const;

/** Writes the player's picture as `name` and counts its magenta and green pixels. */
async function playerColours(name: string): Promise<{ magenta: number; green: number }> {
  const file = path.join(framesDir, name);
  await page.locator('.playback-stage').screenshot({ path: file });
  const pixels = rgbPixels(file, null);
  return { magenta: countNear(pixels, MAGENTA), green: countNear(pixels, GREEN) };
}

/** Switches "Ignore beatmap skin" in the player's settings and waits for the playback again. */
async function toggleIgnoreBeatmapSkin(): Promise<void> {
  await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
  await page.click('#player-settings-button');
  await page.click('[data-category="playback"]');
  await page.click('[data-setting="ignore-beatmap-skin"] [data-switch="ignoreBeatmapSkin"]');
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
  await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
    timeout: 60_000,
  });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
  await mkdir(framesDir, { recursive: true });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      { name: 'HitCircleOverlay.png', data: disc(128, MAGENTA) },
      { name: 'hitcircleoverlay@2x.png', data: disc(256, GREEN) },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  videos = path.join(launched.tempDir, 'out');
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg("a beatmap's own skin elements", () => {
  describe('in the player', () => {
    it("are drawn by default, and left out when the beatmap's skin is ignored", async () => {
      await page.click('#play-button');
      await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      const started = await waitForPlayback(page, (state) => state.playing);
      await page.keyboard.press('Space');
      await waitForPlayback(page, (state) => !state.playing);
      await clickTimeline(page, CIRCLES_TIME, started.range);
      const used = await playerColours('player-beatmap-skin.png');
      expect(used.magenta).toBeGreaterThan(500);
      expect(used.green).toBe(0);

      await toggleIgnoreBeatmapSkin();
      await waitForPlayback(page, (state) => Math.abs(state.time - CIRCLES_TIME) < 60);
      await clickTimeline(page, CIRCLES_TIME, started.range);
      const ignored = await playerColours('player-beatmap-skin-ignored.png');
      expect(ignored).toEqual({ magenta: 0, green: 0 });

      // Back to the default for the exports' page state.
      await toggleIgnoreBeatmapSkin();
      await page.keyboard.press('Escape');
      await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    });
  });

  describe('in an export', () => {
    /** Auto on the circles alone, without cards, at 1280x720 and 30 fps. */
    async function circlesJob(name: string, ignoreBeatmapSkin: boolean): Promise<ExportJob> {
      const job = sampleExportJob();
      if (job.source.kind !== 'auto') throw new Error('The sample job plays Auto');
      job.source = { ...job.source, beatmap: await difficultyKey(page, DIFFICULTY), mods: [] };
      job.video = { ...job.video, width: 1280, height: 720, fps: 30 };
      job.timeline = editTimelineOf(
        {
          ...DEFAULT_PROGRAM_SETTINGS,
          intro: {
            ...DEFAULT_PROGRAM_SETTINGS.intro,
            playerCard: { enabled: false, durationMs: 2000 },
            beatmapCard: { enabled: false, durationMs: 2000 },
          },
          outro: {
            ...DEFAULT_PROGRAM_SETTINGS.outro,
            results: { enabled: false, durationMs: 2000 },
          },
          segments: [{ start: 600, end: 1200, transition: { ...DEFAULT_TRANSITION } }],
        },
        job,
        longPlayFacts(1),
      );
      job.output = { folder: videos, fileNameTemplate: name, range: null };
      job.look.gameplay.ignoreBeatmapSkin = ignoreBeatmapSkin;
      return job;
    }

    /** Exports `job` and counts the magenta and green pixels of its frame at `CIRCLES_TIME`. */
    async function exportColours(job: ExportJob): Promise<{ magenta: number; green: number }> {
      const item = await runExport(page, job);
      expect(item.error).toBeNull();
      const file = videoFile(videos, item);
      const seconds = (CIRCLES_TIME - 600) / 1000;
      const pixels = rgbPixels(file, seconds);
      spawnSync(FFMPEG, [
        '-v',
        'error',
        '-y',
        '-ss',
        String(seconds),
        '-i',
        file,
        '-frames:v',
        '1',
        path.join(framesDir, `${job.output.fileNameTemplate}.png`),
      ]);
      return { magenta: countNear(pixels, MAGENTA), green: countNear(pixels, GREEN) };
    }

    it("draw the beatmap's elements, and leave them out when the job ignores them", async () => {
      const used = await exportColours(await circlesJob('export-beatmap-skin', false));
      expect(used.magenta).toBeGreaterThan(500);
      expect(used.green).toBe(0);
      const ignored = await exportColours(await circlesJob('export-beatmap-skin-ignored', true));
      expect(ignored).toEqual({ magenta: 0, green: 0 });
    });
  });
});
