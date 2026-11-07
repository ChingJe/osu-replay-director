// End-to-end check of the video element, on a synthetic map played by Auto: ffmpeg makes two
// short videos at test time (H.264 with B-frames and AAC sound in MP4, VP9 with Opus sound in
// WebM), each half a second of red, green, blue and white, with a tone. In the studio a video
// element is added and the MP4 chosen through the open dialog (which the test answers); its
// thumbnail is its first frame, and a file of a codec not taken is refused. The export job lists
// the video; the render window draws it twice with the same pixels in every frame, the colours
// of the times they belong to, looping; the WebM draws the same colours. The look travels with a
// layout preset into a fresh library and draws the same there. Screenshots go to
// test-results/e2e (and ORD_CUSTOM_SHOTS, when set).
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { frameTime } from '@ord/core';
import type { ExportJob, ExportQueueItem, PlacedElement, StoredLayoutPreset } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { withLayout } from '../test-support/edit-timeline.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makeMp4 } from '../test-support/videos.ts';
import {
  drawnFrameHashes,
  exportFramesDir,
  extractFrame,
  mixedAudioHash,
  runExport,
  transitionWindows,
} from './export-run.ts';
import { answerImportDialog, invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import {
  COLOURS,
  SEGMENT_MS,
  VIDEO_MS,
  colourName,
  decodeAudio,
  ffmpeg,
  makeVideo,
  pixelAt,
} from './test-videos.ts';
import { savedProject, savedProjectWhen } from './saved.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

/** Where the video element goes (reference pixels): the left of the frame, below the health bar. */
const BOX = { x: 0, y: 120, width: 480, height: 270 };
/** Exports are 1280×720: two thirds of the reference frame. */
const SCALE = 1280 / 1920;

let launched: LaunchedApp;
let page: Page;
let videos: string;

async function shot(name: string, target: Page = page): Promise<void> {
  await waitForStableLayout(target, ['.playback-stage canvas', '[data-studio="library"]']);
  await target.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_CUSTOM_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await target.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

/** Imports the synthetic map into `app`'s library and opens Auto on it in the studio, paused. */
async function openStudio(app: LaunchedApp): Promise<void> {
  const target = app.page;
  await target.setViewportSize({ width: 1600, height: 900 });
  const archive = path.join(app.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(app.app, [archive]);
  await target.waitForSelector('#beatmap-sets[data-state="ready"]');
  await target.click('#import-button');
  await target.click('[data-item="import-files"]');
  await target.waitForSelector('#beatmap-sets[data-count="1"]');
  await target.click('#play-button');
  await target.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(target, (now) => now.playing);
  await target.keyboard.press('Space');
  await waitForPlayback(target, (now) => !now.playing);
  await target.keyboard.press('KeyE');
  await target.waitForSelector('.playback[data-studio]');
}

/** The elements of the layout the page keeps for the play, as the studio last saved it. */
async function savedLayout(): Promise<PlacedElement[]> {
  return (await savedProject(page)).project.layout.elements;
}

/** Waits until the project keeps element `id` matching `check`. */
async function savedElement(id: string, check: string): Promise<void> {
  await savedProjectWhen(page, (saved) => {
    const element = saved.project.layout.elements.find((entry) => entry.id === id);
    return element !== undefined && JSON.stringify(element).includes(check);
  });
}

/** Sets the selected element's box with the inspector's fields, then waits for the project. */
async function placeBox(id: string): Promise<void> {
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
  }, BOX);
  await savedElement(id, `"rect":${JSON.stringify(BOX)}`);
}

/** Queues an export of what the player shows through the export dialog, takes its job and cancels it. */
async function playerJob(target: Page): Promise<ExportJob> {
  await target.keyboard.press('Control+KeyE');
  await target.waitForSelector('dialog[data-dialog="export"][open]');
  await target.click('#export-start');
  await target.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const state = await invoke(target, 'export.queue', {});
  const item = state.items.at(-1)!;
  await invoke(target, 'export.cancel', { id: item.id });
  return item.job;
}

/** `job` small and short enough to draw quickly, into `folder` as `name`. */
function quick(job: ExportJob, folder: string, name: string): ExportJob {
  const copy = structuredClone(job);
  copy.video = { ...copy.video, width: 1280, height: 720, fps: 30 };
  copy.video.motionBlur = { ...copy.video.motionBlur, enabled: false };
  copy.output = { folder, fileNameTemplate: name, range: null };
  return copy;
}

/** Where the first gameplay clip of export `item` starts, video ms (the job's time line). */
function gameplayStart(item: ExportQueueItem): number {
  for (const track of item.job.timeline.video) {
    const clip = track.clips.find((candidate) => candidate.kind === 'gameplay');
    if (clip !== undefined) return clip.start;
  }
  throw new Error('The time line has no gameplay clip');
}

/**
 * The colours export `item` shows in the middle of the video's box at element times `times`
 * (video ms since the gameplay began).
 */
async function coloursAt(
  item: ExportQueueItem,
  folder: string,
  times: readonly number[],
): Promise<string[]> {
  const start = gameplayStart(item);
  const x = Math.round((BOX.x + BOX.width / 2) * SCALE);
  const y = Math.round((BOX.y + BOX.height / 2) * SCALE);
  return times.map((time) =>
    colourName(pixelAt(path.join(folder, item.fileName), (start + time) / 1000, x, y)),
  );
}

/** The colour the video shows at element time `time`, looping. */
const expected = (time: number): string => COLOURS[Math.floor((time % VIDEO_MS) / SEGMENT_MS)]![0];

/** Element times inside each half second (not at its edges), over two plays of the video. */
const TIMES = [250, 750, 1250, 1750, 2250, 2750, 3750];

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await mkdir(screenshotDir, { recursive: true });
  videos = path.join(launched.tempDir, 'videos');
  await mkdir(videos, { recursive: true });
  makeVideo(
    path.join(videos, 'Colours.mp4'),
    ['-c:v', 'libx264', '-bf', '2', '-pix_fmt', 'yuv420p'],
    ['-c:a', 'aac'],
  );
  makeVideo(
    path.join(videos, 'Colours.webm'),
    ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p'],
    ['-c:a', 'libopus'],
  );
  // An H.265 track (a codec not taken), in a sound MP4 container.
  await writeFile(
    path.join(videos, 'h265.mp4'),
    makeMp4({ codec: 'hvc1', samples: [{ size: 64, duration: 40, key: true }] }),
  );
  await openStudio(launched);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the video element', () => {
  let job: ExportJob;
  let drawn: string[];
  let muted: { item: ExportQueueItem; audio: string };
  let id: string;
  const out = () => path.join(launched.tempDir, 'out');

  it('is added in the studio, with its first frame as its thumbnail', async () => {
    await page.click('[data-tab="elements"]');
    await page.click('[data-add-custom="video"]');
    const kind = await page.waitForFunction(() => {
      const shown = document.querySelector('.studio-insp__kind')?.textContent ?? '';
      return shown.includes('custom-') ? shown : null;
    });
    id = (await kind.jsonValue())!.split('·')[1]!.trim();
    // A codec not taken is refused, saying why.
    await answerImportDialog(launched.app, [path.join(videos, 'h265.mp4')]);
    await page.click('[data-asset-pick="file"]');
    // By its words: an earlier toast (the import of the map) can still be on the screen.
    await page
      .locator('.toast', { hasText: '(hvc1) is not supported' })
      .waitFor({ timeout: 10_000 });
    expect(await page.textContent('[data-field="option-file-name"]')).toBe('None');

    await answerImportDialog(launched.app, [path.join(videos, 'Colours.mp4')]);
    await page.click('[data-asset-pick="file"]');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-field="option-file-name"]')?.textContent === 'Colours.mp4',
    );
    await page.waitForSelector('.studio-file__thumb canvas[data-thumb="ready"]', {
      timeout: 30_000,
    });
    // The thumbnail is the first frame: red.
    const thumb = await page.evaluate(() => {
      const canvas = document.querySelector(
        '.studio-file__thumb canvas',
      ) as HTMLCanvasElement | null;
      const data = canvas
        ?.getContext('2d')
        ?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
      return data === undefined ? null : [...data].slice(0, 3);
    });
    expect(colourName(thumb!)).toBe('red');
    await placeBox(id);
    const element = (await savedLayout()).find((entry) => entry.id === id)!;
    expect(element).toMatchObject({
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { fit: 'contain', loop: true, audio: 'muted', volume: 100 },
    });
    expect(element.options.file).toMatch(/^[0-9a-f]{64}$/);
    // The inspector shows its options.
    for (const selector of [
      '[data-select="option-fit"]',
      '[data-switch="option-loop"]',
      '[data-select="option-audio"]',
      '[data-field="option-volume"]',
    ]) {
      await page.waitForSelector(selector, { state: 'attached' });
    }
    await shot('custom-video');
    expect(launched.consoleErrors).toEqual([]);
  });

  it('plays in the preview', async () => {
    await page.keyboard.press('Space');
    await page.waitForFunction(
      () =>
        window.__ordTestPreview?.snapshot().playing &&
        window.__ordTestPreview.snapshot().time > 1000,
      undefined,
      { timeout: 60_000 },
    );
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().playing === false);
    await shot('custom-video-playing');
    expect(launched.consoleErrors).toEqual([]);
  });

  it('is listed by the export job and drawn the same, by its times, in every export', async () => {
    job = await playerJob(page);
    expect(job.look.assets.map((asset) => [asset.name, asset.type])).toEqual([
      ['Colours.mp4', 'mp4'],
    ]);
    const first = await runExport(page, quick(job, out(), 'first'));
    expect(first.error).toBeNull();
    const second = await runExport(page, quick(job, out(), 'second'));
    expect(second.error).toBeNull();
    drawn = await drawnFrameHashes(page, first);
    expect(await drawnFrameHashes(page, second)).toEqual(drawn);
    muted = { item: first, audio: await mixedAudioHash(page, first) };
    expect(await mixedAudioHash(page, second)).toBe(muted.audio);
    expect(await coloursAt(first, out(), TIMES)).toEqual(TIMES.map(expected));
    // A frame of the gameplay, for the eye.
    const frames = exportFramesDir('custom-video');
    await mkdir(frames, { recursive: true });
    const start = gameplayStart(first);
    extractFrame(
      path.join(out(), first.fileName),
      (start + 1250) / 1000,
      path.join(frames, 'blue.png'),
    );
    const extra = process.env.ORD_CUSTOM_SHOTS;
    if (extra) {
      await mkdir(extra, { recursive: true });
      await copyFile(path.join(frames, 'blue.png'), path.join(extra, 'custom-video-export.png'));
    }
  });

  it('holds its last frame when not looping, and draws a WebM the same', async () => {
    const held = structuredClone(job);
    const element = held.look.layout.elements.find((entry) => entry.id === id)!;
    element.options = { ...element.options, loop: false };
    const item = await runExport(page, quick(held, out(), 'held'));
    expect(item.error).toBeNull();
    expect(await coloursAt(item, out(), [250, 1750, 2250, 3750])).toEqual([
      'red',
      'white',
      'white',
      'white',
    ]);

    // The WebM, added to the library as the studio adds it.
    await answerImportDialog(launched.app, [path.join(videos, 'Colours.webm')]);
    const webm = await invoke(page, 'dialog.pickAsset', { types: ['mp4', 'webm'] });
    expect(webm).toMatchObject({ type: 'webm', name: 'Colours.webm' });
    const other = structuredClone(job);
    const swapped = other.look.layout.elements.find((entry) => entry.id === id)!;
    swapped.options = { ...swapped.options, file: webm!.sha256 };
    other.look.assets = [{ sha256: webm!.sha256, type: 'webm', name: 'Colours.webm' }];
    const vp9 = await runExport(page, quick(other, out(), 'webm'));
    expect(vp9.error).toBeNull();
    expect(await coloursAt(vp9, out(), TIMES)).toEqual(TIMES.map(expected));
  });

  it('draws an open group of pictures the same however its frames are reached', async () => {
    // H.264 whose later I-frames are not IDR pictures, each followed by B-frames that refer to
    // the group before: a decoder started at such an I-frame would draw them wrong.
    const file = path.join(videos, 'Open groups.mp4');
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=320x180:rate=25:duration=2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '12',
      '-bf',
      '3',
      '-x264-params',
      'open-gop=1:scenecut=0',
      '-an',
      file,
    ]);
    await answerImportDialog(launched.app, [file]);
    const open = (await invoke(page, 'dialog.pickAsset', { types: ['mp4'] }))!;
    const base = job.look.layout.elements.find((entry) => entry.id === id)!;
    /** The video over the whole frame, on top of everything (so the drawn frames are its). */
    const whole = (elementId: string, loop: boolean): PlacedElement => ({
      ...structuredClone(base),
      id: elementId,
      rect: { x: 0, y: 0, width: 1920, height: 1080 },
      options: { ...base.options, file: open.sha256, fit: 'stretch', loop, audio: 'muted' },
    });
    const withVideo = (elements: PlacedElement[]): ExportJob => {
      const copy = withLayout(job, (layout) => {
        layout.elements = [...layout.elements.filter((entry) => entry.id !== id), ...elements];
      });
      copy.look.assets = [{ sha256: open.sha256, type: 'mp4', name: 'Open groups.mp4' }];
      return copy;
    };
    // Played straight through (looping: once more from its start).
    const straight = await runExport(
      page,
      quick(withVideo([whole('custom-90', true)]), out(), 'open'),
    );
    expect(straight.error).toBeNull();
    // With an element beneath it that holds the last frame, the decoder starts again for every
    // frame once the video has looped, reaching each frame from where it can start.
    const seeking = await runExport(
      page,
      quick(withVideo([whole('custom-91', false), whole('custom-90', true)]), out(), 'open-seek'),
    );
    expect(seeking.error).toBeNull();
    // The frames in the window of a transition are left out: a crossfade shows what follows the
    // play (this video, laid over everything) through the card at a partial opacity, and two
    // videos laid over each other do not blend as one does. Everywhere else the video is
    // what is drawn, however its frames were reached.
    const windows = transitionWindows(straight.job);
    const outside = (hashes: string[]): string[] =>
      hashes.filter((_, n) => {
        const time = frameTime(n, straight.job.video.fps);
        return !windows.some(([start, end]) => start <= time && time < end);
      });
    const drawn = await drawnFrameHashes(page, straight);
    const sought = await drawnFrameHashes(page, seeking);
    expect(outside(sought)).toEqual(outside(drawn));
    // The windows were there to leave out (the default project crosses its cards), and few.
    expect(outside(drawn).length).toBeLessThan(drawn.length);
    expect(outside(drawn).length).toBeGreaterThan(drawn.length - 100);
    // The video plays: its frames differ.
    expect(new Set(outside(drawn)).size).toBeGreaterThan(50);
  });

  it('mixes in its sound only when asked, the same in every export', async () => {
    const mixed = withLayout(job, (layout) => {
      const element = layout.elements.find((entry) => entry.id === id)!;
      element.options = { ...element.options, audio: 'mix', volume: 100 };
    });
    const first = await runExport(page, quick(mixed, out(), 'mixed'));
    expect(first.error).toBeNull();
    const second = await runExport(page, quick(mixed, out(), 'mixed-again'));
    expect(second.error).toBeNull();
    const audio = await mixedAudioHash(page, first);
    expect(await mixedAudioHash(page, second)).toBe(audio);
    expect(audio).not.toBe(muted.audio);
    // The pictures are the same; the tone is heard in the gameplay, not before it.
    expect(await drawnFrameHashes(page, first)).toEqual(drawn);
    const start = gameplayStart(first);
    const withTone = decodeAudio(path.join(out(), first.fileName));
    const without = decodeAudio(path.join(out(), muted.item.fileName));
    const added = (from: number, to: number): number => {
      let sum = 0;
      const a = Math.round((from / 1000) * 48_000);
      const b = Math.round((to / 1000) * 48_000);
      for (let i = a; i < b; i++) sum += ((withTone[i] ?? 0) - (without[i] ?? 0)) ** 2;
      return Math.sqrt(sum / (b - a));
    };
    expect(added(start + 200, start + 1800)).toBeGreaterThan(0.05);
    expect(added(Math.max(0, start - 1500), start - 200)).toBeLessThan(0.005);
  });

  it('travels with a layout preset into another library and draws the same there', async () => {
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    await page.fill('[data-field="layout-preset-name"]', 'With a video');
    await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
    const named = async (): Promise<StoredLayoutPreset | undefined> =>
      (await invoke(page, 'layoutPresets.list', {})).find(
        (entry: StoredLayoutPreset) => entry.layoutPreset.manifest.name === 'With a video',
      );
    await expect.poll(named, { timeout: 10_000 }).toBeDefined();
    const stored = (await named())!;
    expect(stored.layoutPreset.assets.map((asset) => [asset.name, asset.type])).toEqual([
      ['Colours.mp4', 'mp4'],
    ]);
    const file = path.join(launched.tempDir, 'shared', 'With a video.ordlayout');
    await mkdir(path.dirname(file), { recursive: true });
    await launched.app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: target,
      })) as unknown as typeof dialog.showSaveDialog;
    }, file);
    await invoke(page, 'layoutPresets.exportFile', {
      id: stored.id,
      parts: ['layout', 'theme', 'scenes', 'timeline', 'skin', 'cursor', 'export'],
      author: '',
    });

    const other = await launchApp();
    try {
      await openStudio(other);
      await answerImportDialog(other.app, [file]);
      await other.page.click('[data-tab="layouts"]');
      await other.page.click('[data-studio="import-layout-preset"]');
      await other.page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
      expect(await other.page.textContent('dialog[data-dialog="layout-preset-import"]')).toContain(
        'Colours.mp4',
      );
      await other.page.check('[data-field="import-apply"]');
      await other.page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
      await other.page.waitForSelector('dialog[data-dialog="layout-preset-import"]', {
        state: 'detached',
      });
      await other.page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      const theirs = await playerJob(other.page);
      expect(theirs.look.layout).toEqual(job.look.layout);
      expect(theirs.look.assets).toEqual(job.look.assets);
      const item = await runExport(
        other.page,
        quick(theirs, path.join(other.tempDir, 'out'), 'first'),
      );
      expect(item.error).toBeNull();
      expect(await drawnFrameHashes(other.page, item)).toEqual(drawn);
    } finally {
      await other.close();
    }
  });
});
