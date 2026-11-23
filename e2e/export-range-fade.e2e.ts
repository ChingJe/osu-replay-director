// End-to-end check of the fade at the two ends of an exported range: the export dialog offers it
// only for "In to Out" (off to start with, remembered once used), shows the loudness as the
// project's and no longer asks for it, and the job it queues fades the picture from black and to
// black and the sound with it. The video is drawn by the render window and its pictures read back:
// the first frame is all black, the frames in the middle are the range's own frames without the
// fade (hash for hash), the frames in the fades are the same pictures under that much black.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { ExportQueueItem } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import {
  drawnFrameHashes,
  exportEnd,
  exportedPicture,
  greyFrame,
  keepExportFrames,
  mixedAudioHash,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { effectivePrefs } from './saved.ts';
import { openAutoStudio } from './studio-elements.ts';
import { markAt } from './timeline-parts.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

const IN = 11_000;
const OUT = 13_000;
const FPS = 30;
/** The fade the test asks for, ms, and the frames of the range it keeps the pictures of (from its first). */
const FADE_MS = 500;
const KEPT = [0, 6, 30, 59];

const DIALOG = 'dialog[data-dialog="export"][open]';
const FADE_BOX = '[data-export="range-fade"]';
const FADE_SWITCH = '[data-switch="export-range-fade"]';
const FADE_LENGTH = '[data-export="range-fade-length"]';
const FADE_DRAWING = '.export-range-fade__drawing';

/** A screenshot at the two window sizes the user has: 1920×1080 and 1280×720. */
async function shot(name: string): Promise<void> {
  const before = page.viewportSize()!;
  for (const [width, height] of [
    [1920, 1080],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await waitForStableLayout(page, ['.playback-stage canvas']);
    await saveShot(page, `${name}-${width}`);
  }
  await page.setViewportSize(before);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  await markAt(page, IN, 'KeyI');
  await markAt(page, OUT, 'KeyO');
});

afterAll(async () => {
  await launched?.close();
});

/** Whether the options of the range fade are out of reach. */
const fadeInert = (): Promise<boolean> =>
  page.evaluate((selector) => (document.querySelector(selector) as HTMLElement).inert, FADE_BOX);

const switchOn = async (): Promise<boolean> =>
  (await page.getAttribute(FADE_SWITCH, 'aria-checked')) === 'true';

/** Opens the dialog for the range In to Out, at 720p and 30 fps (quick to draw), named `name`. */
async function openForRange(name: string): Promise<void> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector(DIALOG);
  await page.fill('[data-export-name]', name);
  await page.click('[data-select="export-resolution"] .select__btn');
  await page.click('[data-select="export-resolution"] [role="option"][data-value="1280x720"]');
  await page.click('[data-select="export-fps"] .select__btn');
  await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
  await page.click('[data-segmented="export-range"] [data-value="marks"]');
}

/** Queues the job of the open dialog; resolves to its queue item. */
async function queue(): Promise<ExportQueueItem> {
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  return (await invoke(page, 'export.queue', {})).items.at(-1)!;
}

/** The pictures' RGBA bytes (ffmpeg decodes the PNG). */
function rgba(png: Buffer): Buffer {
  const result = spawnSync(
    FFMPEG,
    ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
    { input: png, maxBuffer: 256 * 1024 * 1024 },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  return result.stdout;
}

/** The brightest colour value (not alpha) in `pixels`. */
function brightest(pixels: Buffer): number {
  let most = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    most = Math.max(most, pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
  }
  return most;
}

/** The brightest grey level of a grey frame. */
function greyest(grey: Buffer): number {
  return grey.reduce((most, level) => Math.max(most, level), 0);
}

/** The most `faded`'s colour values are off from `plain`'s times `factor`. */
function worstDeviation(faded: Buffer, plain: Buffer, factor: number): number {
  expect(faded.length).toBe(plain.length);
  let worst = 0;
  for (let i = 0; i < faded.length; i += 4) {
    for (let k = 0; k < 3; k++) {
      worst = Math.max(worst, Math.abs(faded[i + k]! - plain[i + k]! * factor));
    }
  }
  return worst;
}

describe('the export dialog', () => {
  it('shows the loudness as the project’s, and offers the range fade for a range only', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector(DIALOG);
    // The loudness comes from the project's master: shown, not asked for.
    expect(await page.textContent('[data-export-loudness]')).toContain('Normalize to -14 LUFS');
    expect(await page.locator('[data-switch="export-normalize"]').count()).toBe(0);
    // The job file is in the more menu beside the close button, not among the footer's buttons.
    expect(await page.locator(`${DIALOG} .dialog__foot`).textContent()).not.toContain('job file');
    await page.click('[data-export-more]');
    await page.waitForSelector('[role="menu"] [data-item="save-job-file"]');
    await page.click(`${DIALOG} .dialog__head h3`);
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
    // A whole video has no ends to fade: the options are out of reach, and the drawing is not there.
    expect(await fadeInert()).toBe(true);
    expect(await page.isVisible(FADE_DRAWING)).toBe(false);
    // The row is an ordinary one, with a "?" beside its label that explains it.
    expect(await page.textContent('.export-fade-row .export-row__label')).toBe('Fade ends');
    await page.hover('.export-fade-row [data-help="export-range-fade"]');
    await page.waitForSelector('.popover.is-open');
    expect(await page.textContent('.popover.is-open')).toContain('so this is off for it');
    await saveShot(page, 'export-dialog-whole-help', { stable: ['.popover.is-open'] });
    await page.mouse.move(0, 0);
    await page.waitForSelector('.popover', { state: 'detached' });
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    expect(await fadeInert()).toBe(false);
    expect(await page.isVisible(FADE_DRAWING)).toBe(true);
    // Off to start with, a second long.
    expect(await switchOn()).toBe(false);
    expect(await page.inputValue(FADE_LENGTH)).toBe('1.0');
    expect(await page.locator(FADE_LENGTH).isDisabled()).toBe(true);
    await shot('export-range-fade-off');
    await page.click(FADE_SWITCH);
    expect(await switchOn()).toBe(true);
    expect(await page.locator(FADE_LENGTH).isDisabled()).toBe(false);
    await page.fill(FADE_LENGTH, '0.5');
    await page.keyboard.press('Tab');
    expect(await page.inputValue(FADE_LENGTH)).toBe('0.5');
    await shot('export-range-fade-on');
    await saveShot(page, 'export-dialog-range-fade', { stable: ['.export-range-fade'] });
    // Back to the whole video: out of reach again, and the job has no fade.
    await page.click('[data-segmented="export-range"] [data-value="whole"]');
    expect(await fadeInert()).toBe(true);
    // A popover pinned in the dialog ends with it, and does not shut out the next dialog's.
    await page.click('[data-help="export-range-fade"]');
    await page.waitForSelector('.popover.is-open');
    await page.evaluate(() =>
      (document.querySelector('dialog[data-dialog="export"]') as HTMLDialogElement).close(),
    );
    await page.waitForSelector('.popover', { state: 'detached' });
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector(DIALOG);
    await page.hover('[data-help="export-encoder"]');
    await page.waitForSelector('.popover.is-open');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.popover', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    // Nothing was queued, so nothing was remembered either.
    expect((await effectivePrefs(page)).export).not.toMatchObject({ rangeFade: { enabled: true } });
  });
});

describeWithFfmpeg('exporting a range with and without the fade', () => {
  let faded: ExportQueueItem;
  let plain: ExportQueueItem;

  it('queues the fade the dialog was given, and remembers it for the next export', async () => {
    await keepExportFrames(page, KEPT);
    await openForRange('faded');
    await page.click(FADE_SWITCH);
    await page.fill(FADE_LENGTH, '0.5');
    await page.keyboard.press('Tab');
    const queued = await queue();
    expect(queued.job.output.range).toEqual({
      start: expect.closeTo(IN, 3),
      end: expect.closeTo(OUT, 3),
      fadeMs: FADE_MS,
    });
    faded = queued;
    const stored = (await effectivePrefs(page)).export as { rangeFade: unknown };
    expect(stored.rangeFade).toEqual({ enabled: true, ms: FADE_MS });

    // The next export starts from it (the project's range is chosen again; the fade is as it was).
    await openForRange('plain');
    expect(await switchOn()).toBe(true);
    expect(await page.inputValue(FADE_LENGTH)).toBe('0.5');
    await page.click(FADE_SWITCH);
    const second = await queue();
    expect(second.job.output.range!.fadeMs).toBe(0);
    plain = second;
    expect((await effectivePrefs(page)).export).toMatchObject({
      rangeFade: { enabled: false, ms: FADE_MS },
    });
  });

  it('fades the picture from black and to black, and leaves the middle as the range has it', async () => {
    faded = await exportEnd(page, faded.id);
    plain = await exportEnd(page, plain.id);
    expect(faded.error).toBeNull();
    expect(plain.error).toBeNull();
    const hashesFaded = await drawnFrameHashes(page, faded);
    const hashesPlain = await drawnFrameHashes(page, plain);
    expect(hashesFaded).toHaveLength(60);
    expect(hashesPlain).toHaveLength(60);

    const picture = async (item: ExportQueueItem, index: number): Promise<Buffer> =>
      rgba(await exportedPicture(page, item, index));
    // Without the fade the first frame is the play's own, and not black.
    expect(brightest(await picture(plain, 0))).toBeGreaterThan(40);
    // With it, the first frame is black: every colour value is 0.
    expect(brightest(await picture(faded, 0))).toBe(0);
    // Past both fades the frames are the range's own, hash for hash.
    expect(hashesFaded[30]).toBe(hashesPlain[30]);
    // In the fades the picture is the same picture under that much black: frame 6 is 0.4 of the
    // way in, the last frame is 1/15 of the way before the end.
    expect(hashesFaded[6]).not.toBe(hashesPlain[6]);
    const fadeFrames = (FADE_MS * FPS) / 1000;
    // (The black's opacity reaches the graphics card in 255 steps, cut down: a fraction 0.9333 of
    // black is 237/255, which leaves up to a level more of the picture than the product says,
    // and the colour values are whole numbers besides: two levels at most.)
    expect(
      worstDeviation(await picture(faded, 6), await picture(plain, 6), 6 / fadeFrames),
    ).toBeLessThanOrEqual(2);
    expect(
      worstDeviation(await picture(faded, 59), await picture(plain, 59), 1 / fadeFrames),
      'the last frame is nearly black',
    ).toBeLessThanOrEqual(2);
    // The sound fades with the picture: a different mix from the range without the fade.
    expect(await mixedAudioHash(page, faded)).not.toBe(await mixedAudioHash(page, plain));
    // The video file's first frame is black as well (the encoder's black, not the picture's).
    const folder = path.join(launched.tempDir, 'videos');
    expect(greyest(greyFrame(videoFile(folder, faded), 0))).toBeLessThanOrEqual(24);
    expect(greyest(greyFrame(videoFile(folder, plain), 0))).toBeGreaterThan(40);
    expect(render.errors).toEqual([]);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
