// End-to-end check of the timeline's zoom on a project longer than 20 minutes (a sound clip of a
// generated 22-minute WAV on the time line of the synthetic map): Fit shows the whole video from
// its start, Zoom in and out around the playhead keep it on screen, the buttons are disabled at
// the lowest and highest zoom, and playing brings the playhead back into view after the lanes
// were scrolled by hand. Screenshots go to test-results/e2e.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { timelineEnd } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { wavFile } from '../test-support/wav.ts';
import { answerImportDialog, invoke, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';

const LONG_MS = 22 * 60_000;
/** Where the video ends: the sound clip starts at the playhead, not at 0. */
let videoEnd = LONG_MS;
/** The file is 8 kHz, 16-bit mono: about 21 MB. A generated file larger than this is a mistake. */
const MAX_BYTES = 40 * 1024 * 1024;

let launched: LaunchedApp;
let page: Page;

const scroller = '[data-studio="timeline-scroll"]';
const zoomIn = '[data-studio="zoom-in"]';
const zoomOut = '[data-studio="zoom-out"]';
const playhead = '[data-studio="playhead"]';

const metrics = () =>
  page.evaluate((selector) => {
    const view = document.querySelector<HTMLElement>(selector)!;
    const grid = document.querySelector<HTMLElement>('[data-px-per-ms]')!;
    return {
      scrollLeft: view.scrollLeft,
      width: view.clientWidth,
      pxPerMs: Number(grid.dataset.pxPerMs),
    };
  }, scroller);

const disabled = (selector: string): Promise<boolean> => page.locator(selector).isDisabled();

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  const wav = wavFile(LONG_MS, { sampleRate: 8000 });
  expect(wav.length).toBeLessThan(MAX_BYTES);
  await writeFile(path.join(launched.tempDir, 'long.wav'), wav);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await answerImportDialog(launched.app, [path.join(launched.tempDir, 'long.wav')]);
  const added = await invoke(page, 'dialog.pickAsset', { types: ['wav'] });
  await page.click('[data-tab="media"]');
  await page.click('[data-media-import]');
  await page.click(`[data-import="${added!.sha256}"]`);
  await page.click('dialog[data-dialog="media-import"] [data-action="confirm"]');
  await page.waitForSelector('dialog[data-dialog="media-import"]', { state: 'detached' });
  const row = `[data-media="${added!.sha256}"]`;
  await page.hover(row);
  await page.click(`${row} [data-media-use]`);
  await until(
    async () => (await savedProject(page)).project.timeline.audio,
    (tracks) =>
      tracks.some((track) =>
        track.clips.some((clip) => clip.kind === 'media' && clip.duration > LONG_MS - 1000),
      ),
  );
  videoEnd = timelineEnd((await savedProject(page)).project.timeline);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describe('the timeline zoom on a project of 22 minutes', () => {
  it('fits the whole video from its start, and Zoom out is then disabled', async () => {
    await page.click('[data-studio="fit"]');
    const fitted = await metrics();
    expect(fitted.scrollLeft).toBe(0);
    // The whole video fits in the lanes shown: 22 minutes would not at the old lowest zoom.
    // ... and fills them: the end of the video is at the right edge, less the 12 px padding at both
    // ends (a fit that left 24 px over would show a band of empty lanes).
    expect(fitted.width - 232 - (videoEnd * fitted.pxPerMs + 24)).toBeLessThan(3);
    expect(fitted.width - 232 - (videoEnd * fitted.pxPerMs + 24)).toBeGreaterThanOrEqual(-1);
    expect(fitted.pxPerMs).toBeLessThan(0.002);
    expect(await disabled(zoomOut)).toBe(true);
    expect(await disabled(zoomIn)).toBe(false);
    await saveShot(page, 'timeline-zoom-fit-long');
    // Fit scrolls back to the start from wherever the lanes were.
    await page.click(zoomIn);
    await page.click(zoomIn);
    await page.evaluate((selector) => {
      document.querySelector<HTMLElement>(selector)!.scrollLeft = 400;
    }, scroller);
    await page.click('[data-studio="fit"]');
    expect((await metrics()).scrollLeft).toBe(0);
  });

  it('zooms around the playhead, which stays on screen', async () => {
    await page.evaluate(() => window.__ordTestPreview!.seekFrame(60 * 60 * 18));
    await page.waitForFunction(() => window.__ordTestPreview!.time() > 17 * 60_000);
    // The playhead is far to the right at Fit; every Zoom in keeps it where it is on screen.
    await page.click('[data-studio="fit"]');
    // The timeline follows the preview a frame or two behind: its playhead is drawn at the seek
    // before the zoom starts from it.
    await page.waitForSelector(playhead, { state: 'visible' });
    for (let i = 0; i < 12; i++) {
      await page.click(zoomIn);
      expect(await page.locator(playhead).isVisible()).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      await page.click(zoomOut);
      expect(await page.locator(playhead).isVisible()).toBe(true);
    }
  });

  it('disables Zoom in at the highest zoom and Zoom out at the lowest', async () => {
    for (let i = 0; i < 60 && !(await disabled(zoomIn)); i++) await page.click(zoomIn);
    expect(await disabled(zoomIn)).toBe(true);
    expect(await disabled(zoomOut)).toBe(false);
    for (let i = 0; i < 60 && !(await disabled(zoomOut)); i++) await page.click(zoomOut);
    expect(await disabled(zoomOut)).toBe(true);
    expect(await disabled(zoomIn)).toBe(false);
  });

  it('brings the playhead back into view when it plays, after the lanes were scrolled by hand', async () => {
    await page.click('[data-studio="fit"]');
    await page.click(zoomIn);
    await page.click(zoomIn);
    await page.click(zoomIn);
    await page.evaluate(() => window.__ordTestPreview!.seekFrame(0));
    // Scrolled away by a wheel (the page takes it for the user's): the following pauses.
    await page.mouse.move(800, 700);
    await page.locator(scroller).hover();
    await page.mouse.wheel(4000, 0);
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)!.scrollLeft > 1000,
      scroller,
    );
    expect(await page.locator(playhead).isVisible()).toBe(false);
    // Zooming from the toolbar resumes the following; playing then turns the page to the playhead.
    await page.click(zoomIn);
    await page.evaluate(() => window.__ordTestPreview!.play());
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().playing === true);
    await page.waitForFunction(
      (selector) =>
        document.querySelector(selector) !== null &&
        !document.querySelector<HTMLElement>(selector)!.hidden,
      playhead,
    );
    await page.evaluate(() => window.__ordTestPreview!.pause());
  });
});
