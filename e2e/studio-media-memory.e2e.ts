// End-to-end check of the studio memory limit with a 1080p video ffmpeg makes at test time (a
// counter changes the whole picture on every frame, so every frame is its own and a decode that
// went wrong cannot pass for the right one): playing it fills the decoded frames up to their share
// of the limit; lowering the limit in the settings lets go of frames at once, down to the new
// share and never the frame on show; and what the preview draws at a time is the same pixels
// whatever the limit was, before and after the frames were let go of and decoded again.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { FRAME_MS, onFrameGrid, previewHash, waitForPreview } from './preview-rig.ts';
import { savedProject } from './saved.ts';
import { addElement, choosePicture, openAutoStudio } from './studio-elements.ts';
import { ffmpeg } from './test-videos.ts';
import { rulerBox, xOfTime } from './timeline-parts.ts';

const MB = 1024 * 1024;
/** The bytes of a decoded 1080p frame as the cache counts it (1920 × 1088 pixels, 4 bytes each). */
const FRAME_BYTES = 1920 * 1088 * 4;

let launched: LaunchedApp;
let page: Page;
let id: string;

/** What the window's media caches hold now, bytes, and the limit they share. */
const memory = (): Promise<{ limit: number; frames: number; blocks: number; windows: number }> =>
  page.evaluate(() => window.__ordTestMedia!.memory());

/** The element's clip as the project the page keeps has it. */
async function clipOf(): Promise<ElementClip> {
  const { timeline } = (await savedProject(page)).project;
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.elementId === id) return clip;
    }
  }
  throw new Error('The element has no clip');
}

/** Moves the playhead to video time `ms` with a click on the ruler. */
async function seekVideo(ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
}

/** Plays from video time `from` for `ms`, then pauses. */
async function playFor(from: number, ms: number): Promise<void> {
  await seekVideo(from);
  await waitForPreview(page, (now) => now.exact && !now.playing);
  await page.keyboard.press('Space');
  await waitForPreview(page, (now) => now.playing);
  await new Promise((resolve) => setTimeout(resolve, ms));
  await page.keyboard.press('Space');
  await waitForPlayback(page, (state) => !state.playing);
}

/** Chooses the studio memory limit in the settings (which open over the studio and give it back). */
async function chooseLimit(megabytes: number): Promise<void> {
  await page.click('#player-settings-button');
  await page.waitForSelector('.settings');
  await page.click('[data-category="performance"]');
  await page.waitForSelector('.settings__page[data-category="performance"]');
  await page.click('[data-select="studio-memory"] .select__btn');
  await page.click(`.menu [role="option"][data-value="${megabytes}"]`);
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  const videos = path.join(launched.tempDir, 'videos');
  await mkdir(videos, { recursive: true });
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:rate=60:duration=12',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000:duration=12',
    // The whole picture changes colour on every frame.
    '-vf',
    'hue=h=t*180',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-g',
    '120',
    '-bf',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    path.join(videos, 'Counter.mp4'),
  ]);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  id = await addElement(page, 'video');
  await choosePicture(launched.app, page, path.join(videos, 'Counter.mp4'), 'Counter.mp4');
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the studio memory limit', () => {
  it('keeps the decoded frames of a played video within their share of the limit, and the preview the same at any limit', async () => {
    const clip = await clipOf();
    const times = [1000, 4000, 8500, 2500].map((ms) => onFrameGrid(clip.start + ms));
    const hashesAt = async (): Promise<string[]> => {
      const found: string[] = [];
      for (const time of times) found.push(await previewHash(page, time, 120_000));
      return found;
    };

    // 1.5 GB by default: its quarter (384 MB) holds 45 frames of this video, and playing fills it.
    expect((await memory()).limit).toBe(1536 * MB);
    await playFor(clip.start + 200, 3500);
    const full = await memory();
    expect(full.frames).toBeGreaterThan(300 * MB);
    expect(full.frames).toBeLessThanOrEqual(384 * MB + 2 * FRAME_BYTES);
    const reference = await hashesAt();
    // Every time has a picture of its own, so a wrong frame would show.
    expect(new Set(reference).size).toBe(reference.length);

    // Lowered to 512 MB, the frames go down to their quarter (128 MB) at once, with nothing played.
    await chooseLimit(512);
    const lowered = await memory();
    expect(lowered.limit).toBe(512 * MB);
    expect(lowered.frames).toBeLessThanOrEqual(128 * MB + 2 * FRAME_BYTES);
    expect(lowered.frames).toBeLessThan(full.frames);
    expect(lowered.blocks).toBeLessThanOrEqual(64 * MB);

    // Jumping back to where frames were let go of decodes them again: the same pictures.
    expect(await hashesAt()).toEqual(reference);
    // Playing again at the low limit stays within it, and the pictures are the same afterwards.
    await playFor(clip.start + 200, 3500);
    const again = await memory();
    expect(again.frames).toBeLessThanOrEqual(128 * MB + 2 * FRAME_BYTES);
    expect(await hashesAt()).toEqual(reference);

    // Raised again, the frames may fill up as before, and the pictures are still the same.
    await chooseLimit(1536);
    expect((await memory()).limit).toBe(1536 * MB);
    await playFor(clip.start + 200, 3500);
    expect((await memory()).frames).toBeGreaterThan(300 * MB);
    expect(await hashesAt()).toEqual(reference);
  }, 600_000);

  it('never lets go of the frame on show, even at the smallest limit', async () => {
    const clip = await clipOf();
    await chooseLimit(512);
    const at = onFrameGrid(clip.start + 3000);
    const hash = await previewHash(page, at, 120_000);
    const shown = await memory();
    // At least the frame on show is kept, and the picture does not change while nothing moves.
    expect(shown.frames).toBeGreaterThanOrEqual(FRAME_BYTES);
    expect(shown.frames).toBeLessThanOrEqual(128 * MB + 2 * FRAME_BYTES);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const state = await waitForPreview(
      page,
      (now) => now.exact && now.frame === Math.round(at / FRAME_MS),
    );
    expect(state.hash).toBe(hash);
  }, 300_000);
});
