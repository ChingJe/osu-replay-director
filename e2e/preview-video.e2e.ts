// End-to-end check of a video element in the studio's preview, with two videos ffmpeg makes at
// test time: one of half a second each of red, green, blue and white (to read the media time off
// the picture), and one that takes real work to decode (1080p at 60 fps, a key frame every five
// seconds, a counter on every frame). For each: it plays with the video (its picture follows the
// media time instead of standing on the first frame), and a change of its box while paused shows
// at once on the picture that stands still, which is the export's frame bit for bit. The same
// two checks run on a real recording (from the local data folder), whose encoder made the
// choices the synthetic videos do not.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import { drawnFrameHashes, runExport } from './export-run.ts';
import { launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { FRAME_MS, onFrameGrid, previewHash, waitForPreview } from './preview-rig.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import {
  addElement,
  choosePicture,
  openAutoStudio,
  playerJob,
  selectElement,
} from './studio-elements.ts';
import { COLOURS, VIDEO_MS, colourName, ffmpeg, makeVideo } from './test-videos.ts';
import { rulerBox, xOfTime } from './timeline-parts.ts';
import { saveShot } from './shots.ts';

type Box = { x: number; y: number; width: number; height: number };

/** The video's first box (reference pixels), and where it is moved to. */
const FIRST: Box = { x: 100, y: 200, width: 480, height: 270 };
const MOVED: Box = { x: 1100, y: 500, width: 640, height: 360 };

let launched: LaunchedApp;
let page: Page;
let id: string;
let videos: string;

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

/** The colour the video of colours shows `time` ms into it, looping. */
const expected = (time: number): string =>
  COLOURS[Math.floor((((time % VIDEO_MS) + VIDEO_MS) % VIDEO_MS) / 500)]![0];

/**
 * What the preview's picture holds in `box`: its middle pixel's colour, and a checksum of all of
 * it, with where the preview was just before and just after it was read, video ms.
 */
async function readBox(
  box: Box,
): Promise<{ colour: string; sum: number; before: number; after: number }> {
  const { rgb, sum, before, after } = await page.evaluate(
    ([x, y, width, height]) => {
      const before = window.__ordTestPreview!.time();
      const canvas = [
        ...document.querySelectorAll<HTMLCanvasElement>('canvas.preview-canvas'),
      ].find((candidate) => getComputedStyle(candidate).display !== 'none')!;
      const probe = document.createElement('canvas');
      probe.width = 8;
      probe.height = 8;
      const context = probe.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(canvas, x!, y!, width!, height!, 0, 0, 8, 8);
      const data = [...context.getImageData(0, 0, 8, 8).data];
      return {
        before,
        after: window.__ordTestPreview!.time(),
        rgb: data.slice((4 * 8 + 4) * 4, (4 * 8 + 4) * 4 + 3),
        sum: data.reduce((total, value, i) => (total + value * ((i % 97) + 1)) % 1_000_003, 0),
      };
    },
    [box.x, box.y, box.width, box.height] as const,
  );
  return { colour: colourName(rgb), sum, before, after };
}

/** Moves the playhead to video time `ms` with a click on the ruler. */
async function seekVideo(ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
}

/** Sets the selected element's box with the inspector's fields. */
async function setBox(box: Box): Promise<void> {
  await page.evaluate((box) => {
    for (const [field, value] of [
      ['transform-x', box.x],
      ['transform-y', box.y],
      ['transform-width', box.width],
      ['transform-height', box.height],
    ] as const) {
      const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement | null;
      if (input === null) continue;
      input.value = String(value);
      input.dispatchEvent(new Event('change'));
    }
  }, box);
  await savedProjectWhen(page, (saved) => {
    for (const track of saved.project.timeline.video) {
      for (const clip of track.clips) {
        if (clip.kind !== 'element' || clip.elementId !== id) continue;
        return JSON.stringify(clip.transform.rect) === JSON.stringify(box);
      }
    }
    return false;
  });
}

/** Chooses `name` of the test videos for the selected element. */
async function useVideo(name: string): Promise<void> {
  await choosePicture(launched.app, page, path.join(videos, name), name);
}

interface Sample {
  before: number;
  after: number;
  colour: string;
  sum: number;
}

/** Plays from a little before the element's clip (or `from`) for `ms`, reading the box now and then. */
async function playReading(
  clip: ElementClip,
  box: Box,
  ms: number,
  shots: string,
  /** Where to start, ms into the clip. */
  from = -300,
): Promise<Sample[]> {
  await seekVideo(clip.start + from);
  await waitForPreview(page, (now) => now.exact && !now.playing);
  await page.keyboard.press('Space');
  await waitForPreview(page, (now) => now.playing);
  const seen: Sample[] = [];
  const started = Date.now();
  const until = started + ms;
  const shotAt = [started + ms * 0.35, started + ms * 0.7];
  while (Date.now() < until) {
    if (shotAt.length > 0 && Date.now() >= shotAt[0]!) {
      shotAt.shift();
      await saveShot(page, `preview-video-${shots}-${2 - shotAt.length}`);
    }
    const read = await readBox(box);
    seen.push({ ...read, before: read.before - clip.start, after: read.after - clip.start });
  }
  await page.keyboard.press('Space');
  await waitForPlayback(page, (state) => !state.playing);
  return seen;
}

/** Scales the selected element by the corner handle of its box on the monitor, as a user drags it. */
async function dragCornerHandle(): Promise<void> {
  const handle = page.locator('[data-studio="selection"] [data-handle="se"]');
  const box = (await handle.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(from.x - 90, from.y - 50, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
}

/**
 * Makes an edit of the box while paused (`edit`) and checks the picture that stands still: it
 * shows the change without a play or a seek, and its frames are the export's, bit for bit.
 */
async function editedBoxIsTheExports(
  clip: ElementClip,
  name: string,
  edit: () => Promise<void>,
  /** Where the video stands, ms into the clip. */
  where = 700,
): Promise<void> {
  const at = onFrameGrid(clip.start + where);
  const before = await previewHash(page, at);
  await edit();
  // The picture that stands still is drawn again by itself.
  const after = await until(
    async () => (await waitForPreview(page, (now) => now.exact)).hash!,
    (hash) => hash !== before,
    { intervalMs: 100 },
  );
  expect(after).not.toBe(before);
  await saveShot(page, `preview-video-${name}-edited`);
  // And it is the export's frame, bit for bit, at frames of each colour.
  const first = onFrameGrid(clip.start + where - 680);
  const offsets = [80, 380, 680, 1080, 1580];
  const job: ExportJob = structuredClone(await playerJob(page));
  job.output = {
    ...job.output,
    folder: path.join(launched.tempDir, 'out'),
    fileNameTemplate: `compare-${name}`,
    range: { start: first, end: first + 1700, fadeMs: 0 },
  };
  const item = await runExport(page, job);
  expect(item.error).toBeNull();
  const exported = await drawnFrameHashes(page, item);
  const differing: number[] = [];
  for (const offset of offsets) {
    const index = Math.round(offset / FRAME_MS);
    const hash = await previewHash(page, first + index * FRAME_MS);
    if (hash !== exported[index]) differing.push(offset);
  }
  expect(differing).toEqual([]);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  videos = path.join(launched.tempDir, 'videos');
  await mkdir(videos, { recursive: true });
  makeVideo(
    path.join(videos, 'Colours.mp4'),
    ['-c:v', 'libx264', '-bf', '2', '-pix_fmt', 'yuv420p'],
    ['-c:a', 'aac'],
  );
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:rate=60:duration=20',
    // The whole picture changes colour on every frame.
    '-vf',
    'hue=h=t*180',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-g',
    '300',
    '-bf',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-an',
    path.join(videos, 'Heavy.mp4'),
  ]);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  id = await addElement(page, 'video');
  // A new video plays once; these checks follow the colours as it loops.
  await page.click('[data-switch="option-loop"]');
  await page.waitForFunction(
    () =>
      document.querySelector('[data-switch="option-loop"]')?.getAttribute('aria-checked') ===
      'true',
  );
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a video element in the preview', () => {
  it('plays a video of colours with the media time: the colours of the export', async () => {
    await useVideo('Colours.mp4');
    await setBox(FIRST);
    const clip = await clipOf();
    const seen = await playReading(clip, FIRST, 5000, 'colours');
    // A sample is read some frames after the time it is stamped with, and the picture itself a
    // frame or two behind the clock: a colour counts when the video has it within a quarter of a
    // second around the sample.
    const within = (sample: Sample): boolean => {
      for (let t = sample.before - 250; t <= sample.after + 120; t += 25) {
        const media = t + clip.media.inPoint;
        if (media >= 0 && expected(media) === sample.colour) return true;
      }
      return false;
    };
    const playing = seen.filter((sample) => sample.before >= 250);
    // A read takes a good while on a busy computer: it is the colours that count, not how many.
    expect(playing.length).toBeGreaterThan(8);
    expect(playing.filter((sample) => !within(sample))).toEqual([]);
    // It goes through the colours: it is not the first frame held.
    expect(new Set(playing.map((sample) => sample.colour)).size).toBeGreaterThanOrEqual(3);
  });

  it('shows a change of the box of a video of colours at once while paused, as the export draws it', async () => {
    await editedBoxIsTheExports(await clipOf(), 'colours', () => setBox(MOVED));
  });

  it('shows a box scaled with a corner handle of the monitor at once while paused', async () => {
    await setBox(FIRST);
    await selectElement(page, id);
    await editedBoxIsTheExports(await clipOf(), 'colours-handle', dragCornerHandle);
  });

  it('plays a video that takes work to decode: the picture goes on', async () => {
    await useVideo('Heavy.mp4');
    await setBox(FIRST);
    const clip = await clipOf();
    const seen = await playReading(clip, FIRST, 4000, 'heavy');
    // Its counter changes every frame: the picture is not the one frame it started on.
    console.info(seen.map((s) => `${Math.round(s.before)}:${s.sum}`).join(' '));
    const pictures = new Set(seen.filter((sample) => sample.before >= 300).map((s) => s.sum));
    expect(pictures.size).toBeGreaterThanOrEqual(8);
  });

  it('shows a change of the box of a video that takes work to decode at once while paused', async () => {
    await editedBoxIsTheExports(await clipOf(), 'heavy', () => setBox(MOVED), 4500);
  }, 300_000);
});

describeWithLocalData('a recorded video in the preview', [LOCAL_FILES.recordedVideo], () => {
  it('plays a recording: the picture goes on through its first seconds', async () => {
    const file = localPath(LOCAL_FILES.recordedVideo);
    await choosePicture(launched.app, page, file, path.basename(file));
    await setBox(FIRST);
    const clip = await clipOf();
    const seen = await playReading(clip, FIRST, 4000, 'recorded');
    // The picture of a recording changes every frame where something moves: not one frame held.
    const pictures = new Set(seen.filter((sample) => sample.before >= 300).map((s) => s.sum));
    expect(pictures.size).toBeGreaterThanOrEqual(8);
  }, 120_000);

  it('shows a change of the box of a recording at once while paused, as the export draws it', async () => {
    await editedBoxIsTheExports(await clipOf(), 'recorded', () => setBox(MOVED), 5200);
  }, 300_000);
});
