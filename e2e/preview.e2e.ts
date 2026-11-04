// End-to-end check of the studio's preview: it draws the video's frames as the export does
// (the same pixels), plays them on the sound's clock, loops, and keeps a bounded number of
// playbacks. A synthetic map of about 40 s with a break is played by Auto.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { watchRenderWindow } from './export-run.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import {
  FRAME_MS,
  SCENARIOS,
  SPAN,
  comparePreviewWithExport,
  exactAfterMs,
  playStart,
  previewHash,
  scenarioTimeline,
  snapshot,
  waitForPreview,
} from './preview-rig.ts';
import type { Snapshot } from './preview-rig.ts';
import { patchSavedProject, savedProject } from './saved.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav } from './synthetic-map.ts';

let launched: LaunchedApp;
let page: Page;

/** Circles every 400 ms from 1 s to 40 s, with a break from 18 s to 24 s. */
function longOsuFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 40_000; time += 400) {
    if (time > 17_000 && time < 24_000) continue;
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Preview Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Long',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    events: ['2,18000,24000'],
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

let render: { log: string[]; errors: string[] };
let start = 0;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  await mkdir(screenshotDir, { recursive: true });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Preview Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: 'Synthetic Artist - Preview Song (Test Mapper) [Long].osu', data: longOsuFile() },
      { name: 'click.wav', data: clickTrackWav(46_000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await openPlay();
  // The project the play now has is changed to the scenarios, and the play opened again.
  await page.keyboard.press('Escape');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  const saved = await savedProject(page);
  const timeline = scenarioTimeline(saved.project.timeline, saved.project.layout);
  start = playStart(timeline);
  await patchSavedProject(page, (project) => {
    project.timeline = timeline;
    project.inOut = { in: start, out: start + SPAN };
  });
  await openPlay();
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
});

/** Opens the play of the only beatmap in the library, paused at its start. */
async function openPlay(): Promise<void> {
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
}

afterAll(async () => {
  await launched?.close();
});

describe('the studio’s preview', () => {
  /** The frame at video ms `ms`, shown exactly. */
  const showFrame = async (ms: number): Promise<void> => {
    await previewHash(page, ms);
  };

  it('is made when the studio opens and shows the video on the monitor', async () => {
    const state = await waitForPreview(page, (now) => now.ready);
    expect(state.size).toEqual({ width: 1920, height: 1080 });
    await waitForPreview(page, (now) => now.exact);
    await waitForStableLayout(page, ['.preview-canvas', '[data-studio="timeline"]']);
    await page.screenshot({ path: path.join(screenshotDir, 'preview-open.png') });
    expect(await page.isVisible('.preview-canvas')).toBe(true);
  });

  it('draws each frame as the export does: the same pixels', async () => {
    const { unequal, identical } = await comparePreviewWithExport(page, start);
    expect(unequal).toEqual([]);
    console.info(`${identical} of ${SCENARIOS.length} frames are bit for bit the export's`);
    console.info(`Exactly shown after (ms): ${exactAfterMs.join(' ')}`);
    expect(render.errors).toEqual([]);
  });

  it('is photographed at the two window sizes in the crossfade and with a play in a corner', async () => {
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      await showFrame(start + 3000);
      await waitForStableLayout(page, ['.preview-canvas', '[data-studio="timeline"]']);
      await page.screenshot({
        path: path.join(screenshotDir, `preview-${width}-crossfade-three-plays.png`),
      });
      await showFrame(start + 4500);
      await waitForStableLayout(page, ['.preview-canvas', '[data-studio="timeline"]']);
      await page.screenshot({
        path: path.join(screenshotDir, `preview-${width}-play-in-a-group.png`),
      });
    }
  });

  it('plays on the sound’s clock, and skips frames instead of slowing down when the computer is behind', async () => {
    await showFrame(start + 1000);
    await page.evaluate(() => window.__ordTestPreview!.play());
    await waitForPreview(page, (now) => now.playing && now.audio.ms !== null);
    const before = await snapshot(page);
    await page.waitForTimeout(1500);
    const quick = await snapshot(page);
    // The clock ran with real time, however many frames could be drawn.
    expect(quick.time - before.time).toBeGreaterThan(1200);
    expect(quick.time - before.time).toBeLessThan(2000);
    expect(quick.audio.starved).toBe(false);
    // A computer that takes 150 ms for a frame: the clock still runs in real time, frames are skipped.
    await page.evaluate(() => window.__ordTestPreview!.slowDraw(150));
    const slowFrom = await snapshot(page);
    await page.waitForTimeout(1500);
    const slow = await snapshot(page);
    expect(slow.time - slowFrom.time).toBeGreaterThan(1200);
    expect(slow.dropped).toBeGreaterThan(0);
    expect(slow.audio.starved).toBe(false);
    // The picture goes on being drawn while it skips: it is not black.
    for (let i = 0; i < 5; i++) {
      const shown = await snapshot(page);
      expect(
        shown.lit,
        `the share of the picture that is lit (${JSON.stringify(shown)})`,
      ).toBeGreaterThan(0);
      await page.waitForTimeout(150);
    }
    await page.waitForSelector('[data-studio="dropped"]:not([hidden])');
    expect(await page.textContent('[data-studio="dropped"]')).toMatch(/Skipping \d+ frames\/s/);
    await page.screenshot({ path: path.join(screenshotDir, 'preview-dropping-frames.png') });
    await page.evaluate(() => window.__ordTestPreview!.slowDraw(0));
    await page.evaluate(() => window.__ordTestPreview!.pause());
    await waitForPreview(page, (now) => !now.playing);
  });

  it('loops between In and Out, the sound going on without running out', async () => {
    // In and Out on the frame grid: 2 s of the first part.
    for (const [ms, key] of [
      [start + 500, 'KeyI'],
      [start + 2500, 'KeyO'],
    ] as const) {
      await showFrame(ms);
      await page.keyboard.press(key);
    }
    await page.click('[data-studio="loop"]');
    await page.waitForSelector('[data-studio="loop-range"]:not([hidden])');
    await showFrame(start + 1500);
    await page.evaluate(() => window.__ordTestPreview!.play());
    await waitForPreview(page, (now) => now.playing && now.audio.ms !== null);
    const seen: Snapshot[] = [];
    const until = Date.now() + 7000;
    while (Date.now() < until) {
      seen.push(await snapshot(page));
      await page.waitForTimeout(40);
    }
    await page.evaluate(() => window.__ordTestPreview!.pause());
    const turns = seen.filter((now, i) => i > 0 && now.time < seen[i - 1]!.time - 500).length;
    // 7 s of a loop 2 s long, starting 1 s from its end: at least two turns.
    expect(turns).toBeGreaterThanOrEqual(2);
    const times = seen.map((now) => Math.round(now.time - start));
    for (const now of seen) {
      expect(now.time, times.join(' ')).toBeGreaterThan(start + 500 - 150);
      expect(now.time, times.join(' ')).toBeLessThan(start + 2500 + 150);
    }
    expect(seen.every((now) => !now.audio.starved)).toBe(true);
    await page.screenshot({ path: path.join(screenshotDir, 'preview-loop.png') });
    await page.click('[data-studio="loop"]');
  });

  it('holds a bounded number of playbacks however the playhead is moved', async () => {
    const frames = Math.round(SPAN / FRAME_MS);
    const first = Math.round(start / FRAME_MS);
    let seed = 7;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed;
    };
    const counts: number[] = [];
    for (let i = 0; i < 40; i++) {
      const frame = first + (next() % frames);
      await page.evaluate((index) => window.__ordTestPreview!.seekFrame(index), frame);
      await waitForPreview(page, (now) => now.frame === frame && !now.playing);
      counts.push((await snapshot(page)).sessions);
    }
    // Three plays at most are drawn at once here: the shots of a frame and of the one before it, and
    // the HUD's own (`numbers`), are all that are made; the count settles.
    expect(Math.max(...counts)).toBeLessThanOrEqual(8);
    expect(counts.at(-1)).toBe(counts[19]);
  });
});
