// End-to-end check that two clips of one video file each show their own frame in the preview. The
// clips read the file 0.8 s apart and lie side by side; every frame of the file holds its number.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, ElementClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import type { LaunchedApp } from './launch.ts';
import { FRAME_MS, playedFor, waitForFrame, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import {
  addMediaElement,
  placeClipBox,
  savedElementClip,
  savedElementClips,
} from './studio-elements.ts';
import { NUMBERED_FPS, NUMBER_BITS, makeNumberedVideo } from './test-videos.ts';
import { saveShot } from './shots.ts';
import { untilValue } from './timing.ts';

const APART_MS = 800;
/** Where the clips are (reference pixels), of one size. */
const BOXES = [
  { x: 100, y: 200, width: 800, height: 450 },
  { x: 1000, y: 500, width: 800, height: 450 },
] as const;
/** How far the video's time must go between two readings to be a seek, ms. */
const SEEK_MS = 3000;
/** How many frames the picture may be ahead of the time read with it, which are not read at one instant. */
const READ_AHEAD = 4;

/** The number each clip showed (-1 when a block is neither light nor dark) at the preview's `time`, ms. */
interface Reading {
  time: number;
  frames: number[];
}

interface ReadingWindow {
  __clipReadings: { running: boolean; readings: Reading[] };
}

let launched: LaunchedApp;
let page: Page;
let clips: ElementClip[];

async function edit(change: TimelineEdit): Promise<void> {
  const refused = await page.evaluate((one) => window.__ordTestEdit!(one), change);
  if (refused !== null) throw new Error(`The edit ${change.op} was refused: ${refused}`);
}

/** Reads both numbers on every animation frame until `stopReading`. */
async function startReading(): Promise<void> {
  await page.evaluate(
    ([boxes, bits]) => {
      const canvas = [
        ...document.querySelectorAll<HTMLCanvasElement>('canvas.preview-canvas'),
      ].find((candidate) => getComputedStyle(candidate).display !== 'none')!;
      const scale = canvas.width / 1920;
      const strip = document.createElement('canvas');
      strip.width = boxes[0].width * scale;
      strip.height = boxes.length;
      const context = strip.getContext('2d', { willReadFrequently: true })!;
      const state: ReadingWindow['__clipReadings'] = { running: true, readings: [] };
      (window as unknown as ReadingWindow).__clipReadings = state;
      const tick = (): void => {
        if (!state.running) return;
        const time = window.__ordTestPreview!.time();
        for (const [row, box] of boxes.entries()) {
          const [x, y, width] = [box.x * scale, (box.y + 20) * scale, strip.width];
          context.drawImage(canvas, x, y, width, 1, 0, row, width, 1);
        }
        const { data } = context.getImageData(0, 0, strip.width, strip.height);
        const frames = boxes.map((_, row) => {
          let frame = 0;
          for (let bit = 0; bit < bits; bit++) {
            const x = Math.floor(((bit + 0.5) / bits) * strip.width);
            const luma = data[(row * strip.width + x) * 4]!;
            if (luma > 70 && luma < 190) return -1;
            if (luma >= 190) frame += 1 << bit;
          }
          return frame;
        });
        state.readings.push({ time, frames });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [BOXES, NUMBER_BITS] as const,
  );
}

const readingsSoFar = (): Promise<Reading[]> =>
  page.evaluate(() => (window as unknown as ReadingWindow).__clipReadings.readings);

async function stopReading(): Promise<Reading[]> {
  await page.evaluate(() => {
    (window as unknown as ReadingWindow).__clipReadings.running = false;
  });
  return readingsSoFar();
}

/** The number each clip shows in the picture of the player, -1 where it cannot be read. */
async function playerNumbers(): Promise<number[]> {
  const png = await page.locator('.playback-stage canvas:not(.preview-canvas)').screenshot();
  return page.evaluate(
    async ([data, boxes, bits]) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const picture = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const probe = new OffscreenCanvas(picture.width, picture.height);
      const context = probe.getContext('2d')!;
      context.drawImage(picture, 0, 0);
      // The frame of 1920 × 1080 reference pixels is fitted into the canvas.
      const scale = Math.min(picture.width / 1920, picture.height / 1080);
      const left = (picture.width - 1920 * scale) / 2;
      const top = (picture.height - 1080 * scale) / 2;
      return boxes.map((box) => {
        let frame = 0;
        for (let bit = 0; bit < bits; bit++) {
          const x = left + (box.x + ((bit + 0.5) / bits) * box.width) * scale;
          const y = top + (box.y + 20) * scale;
          const luma = context.getImageData(x, y, 1, 1).data[0]!;
          if (luma > 70 && luma < 190) return -1;
          if (luma >= 190) frame += 1 << bit;
        }
        return frame;
      });
    },
    [png.toString('base64'), BOXES, NUMBER_BITS] as const,
  );
}

/** The file's frame that `clip` is to show at the preview's `time`. */
const frameOf = (clip: ElementClip, time: number): number =>
  Math.floor(((time - clip.start + clip.media.inPoint) * NUMBERED_FPS) / 1000 + 1e-6);

const seekClips = (frame: number): Promise<void> =>
  page.evaluate((index) => window.__ordTestPreview!.seekFrame(index), frame);

/** The preview's frame at which the first clip is `ms` into the file. */
const previewFrameAt = (ms: number): number =>
  Math.round((clips[0]!.start + ms - clips[0]!.media.inPoint) / FRAME_MS);

/**
 * What is wrong with the numbers clip `k` showed: it must go forward up to its clock, and after a
 * seek stay on the frame it was on until it shows one of the new time.
 */
function wrongFrames(readings: readonly Reading[], k: number): string[] {
  const wrong: string[] = [];
  const clip = clips[k]!;
  let last = readings[0]!.frames[k]!;
  let earliest = last;
  for (const [i, { time, frames }] of readings.entries()) {
    const shown = frames[k]!;
    const clock = frameOf(clip, time);
    const before = readings[i - 1];
    if (before !== undefined && Math.abs(time - before.time) > SEEK_MS) earliest = clock - 3;
    if (shown === last) continue;
    if (shown < earliest || shown > clock + READ_AHEAD)
      wrong.push(`clip ${k}, reading ${i}: frame ${shown} after ${last}, its clock at ${clock}`);
    last = shown;
    earliest = shown;
  }
  return wrong;
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  const videos = path.join(launched.tempDir, 'videos');
  await mkdir(videos, { recursive: true });
  makeNumberedVideo(path.join(videos, 'Frames.mp4'), 40);
  await openStudioWith(
    page,
    true,
    () => null,
    () => {},
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  const id = await addMediaElement(launched, path.join(videos, 'Frames.mp4'));
  await placeClipBox(page, id, BOXES[0]);

  const { id: _, ...first } = await savedElementClip(page, id);
  const tracks = () =>
    page.evaluate(
      () => (window.__ordTestProject!()!.project as { timeline: EditTimeline }).timeline.video,
    );
  await edit({ op: 'addTrack', kind: 'video', index: (await tracks()).length, group: null });
  const [x, y] = first.transform.position.value;
  await edit({
    op: 'addClip',
    track: (await tracks()).at(-1)!.id,
    clip: {
      ...first,
      duration: first.duration - APART_MS,
      media: { ...first.media, inPoint: first.media.inPoint + APART_MS },
      transform: {
        ...first.transform,
        position: {
          value: [x + BOXES[1].x - BOXES[0].x, y + BOXES[1].y - BOXES[0].y],
          keys: [],
        },
      },
    },
  });
  const file = JSON.stringify(first.options);
  clips = await untilValue(
    async () =>
      (await savedElementClips(page))
        .filter((clip) => clip.type === first.type && JSON.stringify(clip.options) === file)
        .sort((a, b) => a.media.inPoint - b.media.inPoint),
    (found) => found.length === 2,
    { timeoutMs: 60_000 },
  );
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('two clips of one video file in the preview', () => {
  it('each show their own frame while paused, after a jump and after a single step', async () => {
    const at = previewFrameAt(12_300);
    for (const frame of [previewFrameAt(3000), at, at + 1, at + 2, at + 1, previewFrameAt(5000)]) {
      await seekClips(frame);
      await waitForFrame(page, frame);
      await startReading();
      await untilValue(readingsSoFar, (readings) => readings.length > 2, { timeoutMs: 20_000 });
      const { time, frames } = (await stopReading()).at(-1)!;
      expect(frames).toEqual(clips.map((clip) => frameOf(clip, time)));
    }
  }, 120_000);

  it('each show the same frame in the player as in the preview', async () => {
    // An odd frame of the preview is in the middle of a frame of the file, at 30 a second.
    const at = previewFrameAt(15_300) | 1;
    await seekClips(at);
    await waitForFrame(page, at);
    await startReading();
    await untilValue(readingsSoFar, (readings) => readings.length > 2, { timeoutMs: 20_000 });
    const { time, frames } = (await stopReading()).at(-1)!;
    expect(frames).toEqual(clips.map((clip) => frameOf(clip, time)));
    expect(frames[0]).not.toBe(frames[1]);
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => !document.querySelector('.playback[data-studio]'));
    await untilValue(playerNumbers, (shown) => JSON.stringify(shown) === JSON.stringify(frames), {
      timeoutMs: 30_000,
    });
    await saveShot(page, 'player-two-video-clips', { stable: ['.playback-stage canvas'] });
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  }, 120_000);

  it('each play their own frames, and hold their own after a seek until the new one is there', async () => {
    const start = previewFrameAt(1000);
    await seekClips(start);
    await waitForFrame(page, start);
    await startReading();
    await page.keyboard.press('Space');
    await waitForPreview(page, (now) => now.playing);
    await playedFor(page, 1500);
    const parts = [0];
    for (const ms of [12_500, 6000, 20_000]) {
      const from = (await readingsSoFar()).length;
      parts.push(from);
      await seekClips(previewFrameAt(ms));
      // Both have gone on from the frame they were on, each at the new time.
      await untilValue(
        readingsSoFar,
        (readings) => {
          const held = readings[from - 1]!.frames;
          const now = readings.at(-1)!.frames;
          return now.every((frame, k) => frame !== -1 && Math.abs(frame - held[k]!) > 60);
        },
        { timeoutMs: 20_000 },
      );
      await playedFor(page, 1000);
    }
    await page.keyboard.press('Space');
    await waitForPreview(page, (now) => !now.playing);
    const readings = await stopReading();
    expect([...wrongFrames(readings, 0), ...wrongFrames(readings, 1)]).toEqual([]);
    for (const [part, from] of parts.entries()) {
      const played = readings.slice(from, parts[part + 1]);
      for (const k of [0, 1]) {
        const different = new Set(played.map(({ frames }) => frames[k]));
        expect(different.size, `the pictures of clip ${k} in part ${part}`).toBeGreaterThan(5);
      }
    }
  }, 120_000);
});
