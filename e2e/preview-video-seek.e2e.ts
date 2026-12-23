// End-to-end check of what a video element in the studio's preview shows around a seek. The video
// ffmpeg makes at test time has its frame number in binary along its top edge (twelve blocks,
// light or dark) over a busy picture, a key frame every eight seconds, so that a seek has a long
// way to catch up from its key frame. While it plays the test seeks the playhead (far forward,
// far back, within the group of pictures it is in) and reads the picture many times a second:
// until the frame of the new time is decoded the picture must stay on the frame it was on, not for
// long, then it plays on from the new time. A frame decoded on the way from the key frame to the target must
// never be seen. A seek while paused must show the frame of the new time.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import type { LaunchedApp } from './launch.ts';
import { playedFor, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { addMediaElement, placeClipBox, savedElementClip } from './studio-elements.ts';
import { ffmpeg } from './test-videos.ts';
import { rulerBox, xOfTime } from './timeline-parts.ts';
import { quietFor, untilValue } from './timing.ts';

const FPS = 60;
const BITS = 12;
const VIDEO_SECONDS = 40;
/** The longest the picture is waited for to change after a seek, ms. */
const PICTURE_WAIT_MS = 20_000;
/**
 * The longest a playing video may stand after a seek, ms. The longest of the four took 460 to 630 ms
 * in three runs on a busy computer; decoded on the page's thread it was 9 to 14 s in six runs there.
 */
const NEW_PICTURE_MS = 4000;
/** How far forward the player takes a jump of the clock for playing on, frames (`CATCH_UP_MS` of `video-clip.ts`). */
const STEP_FRAMES = 2 * FPS;
/** Where the element's box is (reference pixels); its top edge holds the frame number. */
const BOX = { x: 100, y: 200, width: 960, height: 540 };

let launched: LaunchedApp;
let page: Page;
let id: string;

/** One reading of the picture: the frame number it holds (-1 when no block reads clearly) and the preview's time. */
interface Reading {
  /** `performance.now()` of the reading, ms. */
  at: number;
  frame: number;
  /** The preview's time, ms. */
  time: number;
  /** Set on the first reading that shows the playhead at a seek's target. */
  jump?: boolean;
}

/** What the page keeps while it reads. */
interface ReadingState {
  running: boolean;
  readings: Reading[];
  /** The target of the seek just made until the playhead is there, ms; null after. */
  mark: number | null;
  /** The first frame read after the last seek; null until its reading. */
  first: number | null;
  /** Whether another frame than `first` has been read since. */
  changed: boolean;
}

/** Starts reading the picture in the page on every animation frame; `stopReading` ends it. */
async function startReading(): Promise<void> {
  await page.evaluate(
    ([box, bits]) => {
      const canvas = [
        ...document.querySelectorAll<HTMLCanvasElement>('canvas.preview-canvas'),
      ].find((candidate) => getComputedStyle(candidate).display !== 'none')!;
      const scale = canvas.width / 1920;
      const strip = document.createElement('canvas');
      strip.width = box.width * scale;
      strip.height = 1;
      const context = strip.getContext('2d', { willReadFrequently: true })!;
      const readings: Reading[] = [];
      const state: ReadingState = {
        running: true,
        readings,
        mark: null,
        first: null,
        changed: false,
      };
      (window as unknown as { __seekReading: ReadingState }).__seekReading = state;
      const tick = (): void => {
        if (!state.running) return;
        const at = performance.now();
        const time = window.__ordTestPreview!.time();
        context.drawImage(
          canvas,
          box.x * scale,
          (box.y + 20) * scale,
          box.width * scale,
          1,
          0,
          0,
          strip.width,
          1,
        );
        const data = context.getImageData(0, 0, strip.width, 1).data;
        let frame = 0;
        for (let bit = 0; bit < bits; bit++) {
          const x = Math.floor(((bit + 0.5) / bits) * strip.width);
          const luma = data[x * 4]!;
          // Blocks are 235 (set) or 16 (clear), through the picture's scaling and colours.
          if (luma > 70 && luma < 190) frame = -1;
          if (frame >= 0 && luma >= 190) frame += 1 << bit;
        }
        const reading: Reading = { at, frame, time };
        // The first reading with the playhead at the target of the seek just made.
        if (state.mark !== null && Math.abs(time - state.mark) < 400) {
          reading.jump = true;
          state.mark = null;
          state.first = frame;
        } else if (state.first !== null && frame !== -1 && frame !== state.first) {
          state.changed = true;
        }
        readings.push(reading);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [BOX, BITS] as const,
  );
}

/** Ends the reading and returns what it read. */
async function stopReading(): Promise<Reading[]> {
  return page.evaluate(() => {
    const state = (window as unknown as { __seekReading: ReadingState }).__seekReading;
    state.running = false;
    return state.readings;
  });
}

/** Whether the picture has changed since the last seek. */
const pictureChanged = (): Promise<boolean> =>
  page.evaluate(() => (window as unknown as { __seekReading: ReadingState }).__seekReading.changed);

/** Moves the playhead to clip time `ms` with a click on the ruler, marking the reading. */
async function seekClip(clip: ElementClip, ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  const target = clip.start + ms - clip.media.inPoint;
  const x = await xOfTime(page, target);
  await page.evaluate((t) => {
    const state = (window as unknown as { __seekReading?: ReadingState }).__seekReading;
    if (state !== undefined) Object.assign(state, { mark: t, first: null, changed: false });
  }, target);
  await page.mouse.click(x, ruler.y + ruler.height / 2);
}

/** The video's frame at `mediaMs`: the last one at or before it. */
const frameOfMedia = (mediaMs: number): number => Math.floor((mediaMs * FPS) / 1000 + 1e-6);

beforeAll(async () => {
  const app = await launchWithLongMap();
  launched = app.launched;
  page = launched.page;
  const videos = path.join(launched.tempDir, 'videos');
  await mkdir(videos, { recursive: true });
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=640x360:rate=${FPS}:duration=${VIDEO_SECONDS}`,
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=${BITS}x2:r=${FPS}:d=${VIDEO_SECONDS},format=gray,geq=lum='if(gte(mod(floor(N/pow(2,X)),2),1),235,16)'`,
    '-filter_complex',
    '[0:v]hue=h=t*180,format=yuv420p[bg];[1:v]scale=640:72:flags=neighbor,format=yuv420p[bar];[bg][bar]overlay=0:0',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-g',
    '480',
    '-keyint_min',
    '480',
    '-sc_threshold',
    '0',
    '-bf',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-an',
    path.join(videos, 'Frames.mp4'),
  ]);
  await openStudioWith(
    page,
    true,
    () => null,
    () => {},
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  id = await addMediaElement(launched, path.join(videos, 'Frames.mp4'));
  await placeClipBox(page, id, BOX);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a video element in the preview around a seek', () => {
  it('stays on the frame it showed until the new time is decoded, then plays on from it', async () => {
    const clip = await savedElementClip(page, id);
    const mediaAt = (previewMs: number): number => previewMs - clip.start + clip.media.inPoint;
    // Paused at one second into the video, then playing.
    await seekClip(clip, 1000);
    await waitForPreview(page, (now) => now.exact && !now.playing);
    await startReading();
    await page.keyboard.press('Space');
    await waitForPreview(page, (now) => now.playing);
    await playedFor(page, 500);
    // Far forward (into the group of pictures from 8 to 16 s), back within that group, far forward
    // within it (7 s from its key frame), and far back (6 s from the key frame at 0).
    const seeks = [12_500, 8400, 15_000, 6000];
    for (const ms of seeks) {
      await seekClip(clip, ms);
      const from = performance.now();
      await untilValue(
        pictureChanged,
        (changed) => changed || performance.now() - from > PICTURE_WAIT_MS,
      );
      await playedFor(page, 400);
    }
    await page.keyboard.press('Space');
    const readings = await stopReading();
    const failures: string[] = [];
    let held = -1;
    let target = 0;
    /** The earliest frame the seek may show besides the held one. */
    let earliest = 0;
    let seen = -1;
    let afterSeek = false;
    let jumps = 0;
    /** For each seek: its first reading, how many follow, how many show another picture, the first that does. */
    const shown: { first: Reading; all: number; changed: number; change: Reading | null }[] = [];
    for (const [i, reading] of readings.entries()) {
      const before = readings[i - 1];
      if (before !== undefined && reading.jump === true) {
        // The playhead jumped: the picture shown just before is the one to hold.
        held = before.frame;
        target = frameOfMedia(mediaAt(reading.time));
        // The clock may have come near the target while the picture was waited for.
        const step = target - frameOfMedia(mediaAt(before.time));
        earliest = step >= 0 && step <= STEP_FRAMES ? held : target - 3;
        seen = -1;
        afterSeek = true;
        jumps++;
        shown.push({ first: reading, all: 0, changed: 0, change: null });
      }
      if (!afterSeek) continue;
      const seek = shown.at(-1)!;
      seek.all++;
      if (reading.frame !== -1 && reading.frame !== seek.first.frame) {
        seek.changed++;
        seek.change ??= reading;
      }
      const clock = frameOfMedia(mediaAt(reading.time));
      // Held on the frame before the seek, or at or after the new time and never going back.
      const isHeld = reading.frame === held && seen === -1;
      const isNew =
        reading.frame >= earliest && reading.frame >= seen && reading.frame <= clock + 4;
      if (!isHeld && !isNew) {
        // The first few of each seek say enough.
        if (failures.filter((failure) => failure.startsWith(`seek ${jumps}:`)).length < 4) {
          failures.push(
            `seek ${jumps}: reading ${i} (${Math.round(reading.at)} ms): frame ${reading.frame}, held ${held}, target ${target}, clock ${clock}, last new ${seen}`,
          );
        }
      } else if (!isHeld) {
        seen = reading.frame;
      }
    }
    for (const [i, { first, all, changed, change }] of shown.entries()) {
      const after = change === null ? 'never' : `after ${Math.round(change.at - first.at)} ms`;
      console.log(
        `Video seek ${i + 1} to ${seeks[i]} ms: ${changed} of ${all} readings with a new picture, the first ${after}`,
      );
    }
    expect(jumps).toBe(seeks.length);
    expect(failures).toEqual([]);
    expect(Math.min(...shown.map(({ all }) => all)), 'readings after a seek').toBeGreaterThan(5);
    const stood = seeks.filter((_, i) => shown[i]!.change === null);
    expect(stood, 'the seeks (ms) after which the picture never changed').toEqual([]);
    const waits = shown.map(({ first, change }) => Math.round(change!.at - first.at));
    expect(Math.max(...waits), `the waits for a new picture, ms: ${waits.join(', ')}`).toBeLessThan(
      NEW_PICTURE_MS,
    );
  }, 120_000);

  it('shows the frame of the new time when the seek is made while paused', async () => {
    const clip = await savedElementClip(page, id);
    const mediaAt = (previewMs: number): number => previewMs - clip.start + clip.media.inPoint;
    await startReading();
    for (const ms of [17_300, 2200, 2230, 20_100]) {
      await seekClip(clip, ms);
      await waitForPreview(page, (now) => now.exact && !now.playing);
      // A quiet time: a paused picture must not move on.
      await quietFor(300);
      const readings = await stopReadingAndRestart();
      const last = readings.at(-1)!;
      expect(last.frame).toBe(frameOfMedia(mediaAt(last.time)));
    }
    await stopReading();
  }, 120_000);
});

/** The readings so far, and a new reading started. */
async function stopReadingAndRestart(): Promise<Reading[]> {
  const readings = await stopReading();
  await startReading();
  return readings;
}
