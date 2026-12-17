// End-to-end check of a beatmap's own skin elements: a synthetic map ships a magenta
// `hitcircleoverlay.png` (and a green `@2x` one, which osu! never takes from a beatmap's folder).
// The player draws the magenta overlay on its circles, and stops drawing it once "Ignore beatmap
// skin" is on; an export draws it, and leaves it out when its job ignores the beatmap's skin.
// The pictures are written to `test-results/e2e/beatmap-skin` (`ORD_EXPORT_FRAMES_DIR` names
// another folder).
// The top bar tells when the beatmap's skin is drawn (a marker left of the Skin menu) and the Skin
// menu ends with an "Ignore beatmap skin" checkbox, in the player and in the studio, and for a set
// without skin elements of its own neither is there.
import { playfieldClipsOf } from '@ord/core/edit';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { osuFile } from '../test-support/osu-file.ts';
import { editTimelineOf, longPlayFacts } from './edit-timeline.ts';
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
import { saveShot } from './shots.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import { clickClip } from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
/** A time with the first two circles on screen and not yet hit. */
const CIRCLES_TIME = 900;

const framesDir = exportFramesDir('beatmap-skin');
const SKIN_SET = 'imported:Synthetic Artist - Synthetic Song';
const PLAIN_SET = 'imported:Plain Artist - Plain Song';
const MARKER = '.playback-top [data-player="beatmap-skin"]';
const SKIN_MENU = '[data-select="player-skin"]';
const IGNORE_CHECKBOX = `${SKIN_MENU} [data-footer="ignore-beatmap-skin"]`;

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
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true },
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

/** Plays the set `setId` from the library, paused. */
async function openPlayer(setId: string): Promise<void> {
  await page.click(`#beatmap-sets [data-set-id="${setId}"]`);
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
}

/** The time line of the project the open playback draws. */
async function liveTimeline(): Promise<Parameters<typeof playfieldClipsOf>[0]> {
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  return (live!.project as { timeline: Parameters<typeof playfieldClipsOf>[0] }).timeline;
}

/** Waits for the playback to be mounted again after something marked `.playback` as old. */
async function reloaded(): Promise<void> {
  await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
    timeout: 60_000,
  });
}

/** Ticks or clears the Skin menu's "Ignore beatmap skin" and waits for the playback again. */
async function clickIgnoreInSkinMenu(): Promise<void> {
  await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
  await page.click(`${SKIN_MENU} .select__btn`);
  await page.click(IGNORE_CHECKBOX);
  await reloaded();
}

/** Presses `key` (an undo or a redo of the look) and waits for the playback it reloads. */
async function pressAndReload(key: string): Promise<void> {
  await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
  await page.keyboard.press(key);
  await reloaded();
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
  // The same map without a skin element of its own, under another name; a PNG that is no skin
  // element (a storyboard picture) does not count as one.
  const plainArchive = path.join(launched.tempDir, 'picked', 'Plain Artist - Plain Song.osz');
  await writeFile(
    plainArchive,
    makeZip([
      {
        name: 'Plain Artist - Plain Song (Test Mapper) [Auto Test].osu',
        data: osuFile({
          general: {
            AudioFilename: 'click.wav',
            AudioLeadIn: 0,
            Mode: 0,
            StackLeniency: undefined,
          },
          metadata: {
            Title: 'Plain Song',
            Artist: 'Plain Artist',
            Creator: 'Test Mapper',
            Version: 'Auto Test',
          },
          difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
          events: [],
          timingPoints: ['0,500,4,1,0,70,1,0'],
          hitObjects: ['100,100,1000,5,0,0:0:0:0:', '220,140,1500,1,2,0:0:0:0:'],
        }),
      },
      { name: 'click.wav', data: clickTrackWav(4000), deflate: true },
      { name: 'sb/picture.png', data: disc(32, GREEN) },
    ]),
  );
  await answerImportDialog(launched.app, [archive, plainArchive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="2"]');
  // New projects ignore the beatmap's skin unless the player turned that off; these tests look at
  // the beatmap's own elements, so they turn it off first.
  await page.click('#settings-button');
  await page.click('[data-category="playback"]');
  await page.click('[data-setting="ignore-beatmap-skin"] [data-switch="ignoreBeatmapSkin"]');
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
  videos = path.join(launched.tempDir, 'out');
});

afterAll(async () => {
  await launched?.close();
});

describe("the notice of a beatmap's skin", () => {
  it('is absent for a set without skin elements, which has no checkbox either', async () => {
    await openPlayer(PLAIN_SET);
    expect(await page.locator(MARKER).count()).toBe(1);
    expect(await page.isVisible(MARKER)).toBe(false);
    await page.click(`${SKIN_MENU} .select__btn`);
    expect(await page.locator(IGNORE_CHECKBOX).count()).toBe(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });

  it("shows in the player, and the Skin menu's checkbox turns it off and on", async () => {
    await openPlayer(SKIN_SET);
    await page.waitForSelector(MARKER, { state: 'visible' });
    expect(await page.textContent(MARKER)).toContain('Using beatmap skin');
    expect(await page.getAttribute(MARKER, 'data-tip')).toContain('Ignore beatmap skin');
    await saveShot(page, 'beatmap-skin-notice-player');
    await page.click(`${SKIN_MENU} .select__btn`);
    expect(await page.getAttribute(IGNORE_CHECKBOX, 'aria-checked')).toBe('false');
    await saveShot(page, 'beatmap-skin-notice-menu');
    await page.keyboard.press('Escape');

    await clickIgnoreInSkinMenu();
    expect(await page.isVisible(MARKER)).toBe(false);
    // The menu wrote the project's clips, not Settings: its row still has what the player set.
    await page.click('#player-settings-button');
    await page.click('[data-category="playback"]');
    expect(
      await page.getAttribute(
        '[data-setting="ignore-beatmap-skin"] [data-switch="ignoreBeatmapSkin"]',
        'aria-checked',
      ),
    ).toBe('false');
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.click(`${SKIN_MENU} .select__btn`);
    expect(await page.getAttribute(IGNORE_CHECKBOX, 'aria-checked')).toBe('true');
    await page.keyboard.press('Escape');

    await clickIgnoreInSkinMenu();
    await page.waitForSelector(MARKER, { state: 'visible' });
  });

  it("is in the studio's top bar too: the menu and the clip's own switch write the same clips", async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await reloaded();
    await page.waitForSelector(MARKER, { state: 'visible' });
    expect(await page.isVisible(SKIN_MENU)).toBe(true);
    await saveShot(page, 'beatmap-skin-notice-studio');
    // The bar holds what it has without pushing a control out of it, narrow or wide.
    for (const width of [1280, 1536, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const fits = await page.$eval('.playback-top', (bar) => bar.scrollWidth <= bar.clientWidth);
      expect(fits, `top bar at ${width}`).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
    const timeline = (live!.project as { timeline: Parameters<typeof playfieldClipsOf>[0] })
      .timeline;
    await clickClip(page, playfieldClipsOf(timeline)[0]!.id);
    const SWITCH = '[data-switch="clip-ignoreBeatmapSkin"]';
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('false');
    await page.click(SWITCH);
    await reloaded();
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('true');
    // The notice follows the gameplay clip. The menu's tick is over every clip it writes that has
    // the switch (the skin elements too), which differ from the gameplay clip now: half ticked.
    expect(await page.isVisible(MARKER)).toBe(false);
    await page.click(`${SKIN_MENU} .select__btn`);
    expect(await page.getAttribute(IGNORE_CHECKBOX, 'aria-checked')).toBe('mixed');
    await page.keyboard.press('Escape');
    await pressAndReload('Control+z');
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('false');
    await page.waitForSelector(MARKER, { state: 'visible' });
    await pressAndReload('Control+Shift+z');
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('true');
    await pressAndReload('Control+z');
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('false');
    await clickIgnoreInSkinMenu();
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('true');
    await pressAndReload('Control+z');
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('false');
    // Two clips that differ: the checkbox is half ticked, and one click ticks both as one step.
    const [only] = playfieldClipsOf(await liveTimeline());
    const refused = await page.evaluate(
      ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id!], at: at!, alone: false }),
      [only!.id, only!.start + 1000] as const,
    );
    expect(refused).toBeNull();
    const [, later] = playfieldClipsOf(await liveTimeline());
    await page.evaluate(
      (id) =>
        window.__ordTestEdit!({
          op: 'setPlayfieldLook',
          clips: [id],
          patch: { ignoreBeatmapSkin: true },
        }),
      later!.id,
    );
    // The first clip is the one the playback was loaded for, so it is not loaded again.
    await page.click(`${SKIN_MENU} .select__btn`);
    await page.waitForSelector(`${IGNORE_CHECKBOX}[aria-checked="mixed"]`);
    await saveShot(page, 'beatmap-skin-menu-mixed');
    await page.keyboard.press('Escape');
    await clickIgnoreInSkinMenu();
    expect(
      playfieldClipsOf(await liveTimeline()).map((clip) => clip.look.ignoreBeatmapSkin),
    ).toEqual([true, true]);
    await pressAndReload('Control+z');
    expect(
      playfieldClipsOf(await liveTimeline()).map((clip) => clip.look.ignoreBeatmapSkin),
    ).toEqual([false, true]);
    // Back to the one clip the project began with (these two steps change nothing the first draws).
    for (let step = 0; step < 2; step++) await page.keyboard.press('Control+z');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-studio="timeline"] [data-clip]').length > 0,
    );
    expect(playfieldClipsOf(await liveTimeline())).toHaveLength(1);
    // The player draws what the project has.
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.waitForSelector(MARKER, { state: 'visible' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });
});

describeWithFfmpeg("a beatmap's own skin elements", () => {
  describe('in the player', () => {
    it("are drawn by default, and left out when the beatmap's skin is ignored", async () => {
      await openPlayer(SKIN_SET);
      const started = await waitForPlayback(page, (state) => state.playing);
      await page.keyboard.press('Space');
      await waitForPlayback(page, (state) => !state.playing);
      await clickTimeline(page, CIRCLES_TIME, started.range);
      const used = await playerColours('player-beatmap-skin.png');
      expect(used.magenta).toBeGreaterThan(500);
      expect(used.green).toBe(0);

      await clickIgnoreInSkinMenu();
      await waitForPlayback(page, (state) => Math.abs(state.time - CIRCLES_TIME) < 60);
      await clickTimeline(page, CIRCLES_TIME, started.range);
      const ignored = await playerColours('player-beatmap-skin-ignored.png');
      expect(ignored).toEqual({ magenta: 0, green: 0 });

      // Back to the default for the exports' page state.
      await clickIgnoreInSkinMenu();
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
          ...TEST_PLAN,
          intro: {
            ...TEST_PLAN.intro,
            playerCard: { enabled: false, duration: 2000 },
            beatmapCard: { enabled: false, duration: 2000 },
          },
          outro: {
            ...TEST_PLAN.outro,
            results: { enabled: false, duration: 2000 },
          },
          keep: [{ start: 600, end: 1200 }],
        },
        job,
        longPlayFacts(1),
      );
      job.output = { folder: videos, fileNameTemplate: name, range: null };
      for (const clip of playfieldClipsOf(job.timeline))
        clip.look.ignoreBeatmapSkin = ignoreBeatmapSkin;
      return job;
    }

    /** Exports `job` and counts the magenta and green pixels of its frame at `CIRCLES_TIME`. */
    async function exportColours(job: ExportJob): Promise<{ magenta: number; green: number }> {
      const item = await runExport(page, job);
      expect(item.error).toBeNull();
      const file = videoFile(videos, item);
      const seconds = (CIRCLES_TIME - 600) / 1000;
      const pixels = rgbPixels(file, seconds);
      spawnSync(
        FFMPEG,
        [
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
        ],
        { windowsHide: true },
      );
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
