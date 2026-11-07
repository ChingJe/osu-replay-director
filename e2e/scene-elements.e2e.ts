// End-to-end check of the layout's elements in the scenes other than the gameplay, on a synthetic
// map played by Auto:
//
// - In the studio a text and a picture are added to the results and to the player card while
//   the scene's clip is shown: the monitor draws them over the scene (the pixels under a picture
//   change when it moves away), they are selected, moved and resized there, and the inspector
//   lists the scenes they show in.
// - The preview of the whole video draws them over its scenes, as the export does.
// - The job the player queues draws them the same in two exports, frame by frame, and only in
//   their scenes: without them, the gameplay and the beatmap card draw the same pixels. In their
//   scenes they fade in and out with the scene's card: a picture's pixels are those of the frame
//   without it blended with the picture by the card's opacity, frame by frame.
// - A video shown in the results only shows the frames of its time in the results' clip, and its
//   sound, mixed in, is heard there and not in the gameplay.
// - The tokens of the date, the skin, the status and the beatmap's page have values in the
//   gameplay, those the thumbnail writes, and the export job carries the same date of the play.
// - Removing the unused files in the settings keeps the files a layout preset, a project and a
//   thumbnail use, each on its own, and removes the file nothing uses.
// - A replay that fails draws the elements of the beatmap card and of the failure card in those
//   scenes, and nothing of them in the failure effect or the gameplay.
//
// Screenshots go to test-results/e2e (and ORD_SCENE_ELEMENT_SHOTS, when set).
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { frameTime } from '@ord/core';
import { cardMix } from '../packages/core/src/edit/plan/card-mix.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import { trackJoins } from '../packages/core/src/edit/transition.ts';
import type { VideoClip } from '../packages/core/src/edit/edit-timeline.ts';
import type {
  ExportJob,
  ExportQueueItem,
  PlacedElement,
  SceneKind,
  StoredLayoutPreset,
} from '@ord/core';
import { cardAlpha } from '../packages/web/src/scenes/scene-timing.ts';
import { zonedDateToken } from '../packages/core/src/export/play-file-name.ts';
import { makeZip } from '../test-support/archives.ts';
import { withLayout } from '../test-support/edit-timeline.ts';
import { osrFile } from '../test-support/osr.ts';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng } from '../test-support/images.ts';
import {
  difficultyKey,
  drawnFrameHashes,
  exportFramesDir,
  exportedClips,
  exportedExtent,
  extractFrame,
  runExport,
} from './export-run.ts';
import { answerImportDialog, invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import {
  addElement,
  choosePicture,
  openAutoStudio,
  placeElement,
  playerJob,
  quickJob,
  savedLayout,
  selectElement,
} from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { savedTimeline } from './timeline-parts.ts';
import { syntheticBeatmapMd5 } from './synthetic-replay.ts';
import {
  COLOURS,
  SEGMENT_MS,
  VIDEO_MS,
  colourName,
  decodeAudio,
  makeVideo,
  pixelAt,
} from './test-videos.ts';
import type { ProgramClip } from '../test-support/program-settings.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { rulerBox } from './timeline-parts.ts';

const CANVAS = '.playback-stage canvas.preview-canvas';
const MONITOR = '[data-studio="monitor"]';
/** The ids the synthetic map's `.osu` gives: made up, for the page's link. */
const IDS = { BeatmapID: 4321, BeatmapSetID: 1234 };
const framesDir = exportFramesDir('scene-elements');

/** A `width`×`height` picture of one colour with a white border. */
function picture(width: number, height: number, rgb: [number, number, number]): Uint8Array {
  return makePng(width, height, (x, y) =>
    x < 4 || y < 4 || x >= width - 4 || y >= height - 4 ? [255, 255, 255, 255] : [...rgb, 255],
  );
}

/** The pictures of the test, by file name. */
const PICTURES: Record<string, Uint8Array> = {
  'Results.png': picture(160, 90, [220, 40, 60]),
  'Intro.png': picture(120, 120, [40, 200, 90]),
  'Portrait.png': picture(64, 64, [250, 200, 30]),
  'Project.png': picture(80, 40, [30, 120, 240]),
  'Thumb.png': picture(100, 60, [180, 60, 220]),
  'Loose.png': picture(50, 50, [90, 90, 90]),
};

/** The colours of the pictures' middles. */
const RESULTS_RGB = [220, 40, 60] as const;
const INTRO_RGB = [40, 200, 90] as const;

/** Exports are 1280×720: two thirds of the reference frame. */
const SCALE = 1280 / 1920;
const FPS = 30;

/**
 * The time to read frame `n` of an export at: ffmpeg seeks to the first frame at or after it, so
 * a little before the frame's own time (which the file may round).
 */
function frameSeconds(n: number): number {
  return Math.max(0, (n - 0.4) / FPS);
}

/** The pixel of an export at the middle of the box `rect` (reference pixels). */
function middleOf(rect: { x: number; y: number; width: number; height: number }): [number, number] {
  return [
    Math.round((rect.x + rect.width / 2) * SCALE),
    Math.round((rect.y + rect.height / 2) * SCALE),
  ];
}

/** The hash the library names a picture of the test by. */
function hashOf(name: string): string {
  return createHash('sha256').update(PICTURES[name]!).digest('hex');
}

let launched: LaunchedApp;
let page: Page;
let pictures: string;
/** The elements added to the scenes, and the job the player queues with them. */
const added: string[] = [];
let job: ExportJob;

/** A screenshot named `name`, once the parts `ready` (the studio's by default) are laid out. */
async function shot(name: string, ready = [CANVAS, '[data-studio="library"]']): Promise<void> {
  await waitForStableLayout(page, ready);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_SCENE_ELEMENT_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await page.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

/** Sets the inspector's field `field` to `value` and commits it. */
async function setField(field: string, value: number): Promise<void> {
  await page.evaluate(
    ([field, value]) => {
      const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement;
      input.value = String(value);
      input.dispatchEvent(new Event('change'));
    },
    [field, value] as const,
  );
}

/** Waits for the project kept to have the element `id` with `match` true of it. */
async function waitForElement(
  id: string,
  match: (element: Awaited<ReturnType<typeof savedLayout>>[number]) => boolean,
): Promise<void> {
  await expect
    .poll(async () => {
      const element = (await savedLayout(page)).find((entry) => entry.id === id);
      return element !== undefined && match(element);
    })
    .toBe(true);
}

/** The position of the clip of the element `id` in the project the page keeps. */
async function positionOfClip(id: string): Promise<[number, number]> {
  const timeline = await savedTimeline(page);
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.elementId === id) {
        return clip.transform.position.value as [number, number];
      }
    }
  }
  throw new Error(`No clip of ${id}`);
}

/** Shows the scene of the clip `clip` on the monitor, where it is named `name`. */
async function showScene(clip: string, name: string): Promise<void> {
  await page.click(`[data-clip="${clip}"]`);
  await page.waitForSelector(`${MONITOR}[data-scene="${name}"]`);
  await previewIsExact();
}

/** Waits until the preview's picture is exactly the video's frame at the playhead. */
async function previewIsExact(): Promise<void> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true);
}

/**
 * The pixels of the canvas under the box `rect` (reference pixels), without the monitor's
 * outlines over it.
 */
async function pixelsUnder(rect: { x: number; y: number; width: number; height: number }) {
  const outlines = (shown: boolean) =>
    page.evaluate((shown) => {
      for (const node of document.querySelectorAll<HTMLElement>('.studio-sel, .studio-hover')) {
        node.style.visibility = shown ? '' : 'hidden';
      }
    }, shown);
  await outlines(false);
  try {
    const canvas = (await page.locator(CANVAS).boundingBox())!;
    const scale = canvas.width / 1920;
    // Two frames, so that what the last change drew is on the canvas.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    return await page.screenshot({
      clip: {
        x: canvas.x + rect.x * scale,
        y: canvas.y + rect.y * scale,
        width: rect.width * scale,
        height: rect.height * scale,
      },
    });
  } finally {
    await outlines(true);
  }
}

/** The pixels under `rect` once they stay the same for a while (the canvas drawn). */
async function stablePixels(rect: { x: number; y: number; width: number; height: number }) {
  let last = await pixelsUnder(rect);
  for (let tries = 0; tries < 50; tries++) {
    await page.waitForTimeout(200);
    const now = await pixelsUnder(rect);
    if (now.equals(last)) return now;
    last = now;
  }
  throw new Error('The canvas keeps changing');
}

/**
 * Makes the page's pictures and videos of the library arrive `ms` late from now on (0: on time
 * again), so that a picture is loaded only after the monitor has drawn its scene.
 */
async function delayLibraryFiles(ms: number): Promise<void> {
  await page.evaluate((ms) => {
    const page = window as typeof window & { __onTimeFetch?: typeof fetch };
    page.__onTimeFetch ??= window.fetch;
    const onTime = page.__onTimeFetch;
    window.fetch =
      ms === 0
        ? onTime
        : async (input, init) => {
            const url =
              typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
            if (url.startsWith('ord://asset/')) await new Promise((wait) => setTimeout(wait, ms));
            return onTime.call(window, input, init);
          };
  }, ms);
}

/** Selects the element `id` through its clip on the timeline. */
async function selectLayer(id: string): Promise<void> {
  await selectElement(page, id);
}

/** Adds a text written `text` at (`x`, `y`) to the scene shown; resolves to its id. */
async function addText(text: string, x: number, y: number): Promise<string> {
  const id = await addElement(page, 'text');
  await placeElement(page, id, x, y);
  await page.fill('[data-field="option-text"]', text);
  await page.locator('[data-field="option-text"]').blur();
  await waitForElement(id, (element) => element.options.text === text);
  return id;
}

/** Adds the picture `name` at (`x`, `y`) to the scene shown; resolves to its id. */
async function addPicture(name: string, x: number, y: number): Promise<string> {
  const id = await addElement(page, 'image');
  await choosePicture(launched.app, page, path.join(pictures, name), name);
  await placeElement(page, id, x, y);
  return id;
}

/** Which clip of `clips` frame `n` shows. */
function clipOfFrame(clips: readonly ProgramClip[], n: number): ProgramClip | null {
  const time = frameTime(n, FPS);
  return clips.find((clip) => clip.start <= time && time < clip.start + clip.duration) ?? null;
}

/** The name of a clip in the tallies below: its scene, or its kind. */
function clipName(clip: ProgramClip | null): string {
  return clip === null ? 'none' : clip.kind === 'scene' ? clip.scene : clip.kind;
}

/**
 * The stretches of video time where a transition at a join is under way, as `[start, end)`: a
 * card is drawn over its neighbour there, and what follows the card with it.
 */
function transitionWindows(job: ExportJob): [number, number][] {
  const { timeline } = job;
  const windows: [number, number][] = [];
  for (const track of timeline.video) {
    for (const join of trackJoins(track, timeline.clockRate, 1000 / FPS).values()) {
      if (join.kind !== 'cut') windows.push([join.start, join.end]);
    }
  }
  return windows;
}

/**
 * How many frames of each clip (by `clipName`) the drawn hashes `drawn` have, and how many of them
 * differ from `plain`'s. The frames in a transition's window are counted apart, as `transition`:
 * in a crossfade the elements of a card show over the clip next to it.
 */
function tally(
  item: ExportQueueItem,
  drawn: readonly string[],
  plain: readonly string[],
): (name: string) => { frames: number; differing: number } {
  const clips = exportedClips(item);
  const windows = transitionWindows(item.job);
  const counts = new Map<string, { frames: number; differing: number }>();
  for (const [n, hash] of drawn.entries()) {
    const time = frameTime(n, FPS);
    const name = windows.some(([start, end]) => start <= time && time < end)
      ? 'transition'
      : clipName(clipOfFrame(clips, n));
    const count = counts.get(name) ?? { frames: 0, differing: 0 };
    count.frames++;
    if (hash !== plain[n]) count.differing++;
    counts.set(name, count);
  }
  return (name) => counts.get(name) ?? { frames: 0, differing: 0 };
}

/**
 * How much of the card of `clip` shows at video time `t`: its own entrance and exit (the side a
 * transition takes over is at rest) times the share of it that the transitions at its joins leave.
 */
function cardOpacityAt(
  job: ExportJob,
  clip: Extract<VideoClip, { kind: 'scene' }>,
  t: number,
): number {
  const { timeline } = job;
  const track = timeline.video.find((candidate) => candidate.clips.includes(clip))!;
  const joins = trackJoins(track, timeline.clockRate, 1000 / FPS);
  const next = track.clips[track.clips.indexOf(clip) + 1];
  const into = joins.get(clip.id);
  const out = next === undefined ? undefined : joins.get(next.id);
  const duration = clip.inPoint + clip.duration;
  const sceneTime = clip.inPoint + (t - clip.start);
  const edges = {
    entrance: into === undefined || into.kind === 'cut',
    exit: out === undefined || out.kind === 'cut',
  };
  const own = cardAlpha(job.look.scenes[clip.scene].template, sceneTime, duration, edges);
  // The card is the right clip of the join into it and the left clip of the join out of it.
  const entering = into === undefined ? 1 : cardMix(into, t).right;
  const leaving = out === undefined ? 1 : cardMix(out, t).left;
  return own * entering * leaving;
}

/** The frames of scene `scene` in the job, each with its time in the scene and its card's opacity. */
function sceneFrames(
  job: ExportJob,
  scene: SceneKind,
): { n: number; sceneTime: number; alpha: number }[] {
  const clip = job.timeline.video
    .flatMap((track) => track.clips)
    .find((entry): entry is Extract<VideoClip, { kind: 'scene' }> => {
      return entry.kind === 'scene' && entry.scene === scene;
    })!;
  const frames: { n: number; sceneTime: number; alpha: number }[] = [];
  for (let n = Math.ceil((clip.start * FPS) / 1000) - 1; ; n++) {
    const time = frameTime(n, FPS);
    if (time < clip.start) continue;
    if (time >= clip.start + clip.duration) break;
    frames.push({ n, sceneTime: time - clip.start, alpha: cardOpacityAt(job, clip, time) });
  }
  return frames;
}

/**
 * Checks that in the frames of `scene` the elements fade with the card: a frame where the card is
 * not there at all is the frame without them; one where it is, is not; and at the middle of the
 * picture `rect` of colour `rgb`, the pixels are those without it blended with it by the card's
 * opacity, at the first frames, half way in, in the middle and half way out.
 */
function expectFadingWithCard(parts: {
  job: ExportJob;
  scene: SceneKind;
  drawn: readonly string[];
  plain: readonly string[];
  files: { readonly with: string; readonly without: string };
  rect: { x: number; y: number; width: number; height: number };
  rgb: readonly number[];
}): void {
  const frames = sceneFrames(parts.job, parts.scene);
  expect(frames.length).toBeGreaterThan(FPS);
  for (const { n, alpha } of frames) {
    if (alpha === 0) expect(parts.drawn[n]).toBe(parts.plain[n]);
    else if (alpha > 0.05) expect(parts.drawn[n]).not.toBe(parts.plain[n]);
  }
  const template = parts.job.look.scenes[parts.scene].template;
  const nearest = (sceneTime: number) =>
    frames.reduce((best, frame) =>
      Math.abs(frame.sceneTime - sceneTime) < Math.abs(best.sceneTime - sceneTime) ? frame : best,
    );
  const last = frames.at(-1)!.sceneTime;
  const picked = [
    frames[0]!,
    frames[1]!,
    nearest(template.inMs / 2),
    nearest(last / 2),
    nearest(last - template.outMs / 2),
  ];
  const [x, y] = middleOf(parts.rect);
  for (const { n, alpha } of picked) {
    const seconds = frameSeconds(n);
    const under = pixelAt(parts.files.without, seconds, x, y);
    const shown = pixelAt(parts.files.with, seconds, x, y);
    const expected = under.map((value, i) => value * (1 - alpha) + parts.rgb[i]! * alpha);
    for (let i = 0; i < 3; i++) {
      expect(
        Math.abs(shown[i]! - expected[i]!),
        `${parts.scene} frame ${n} at ${alpha}`,
      ).toBeLessThan(20);
    }
  }
}

/** How far apart two colours are (the largest difference of a channel). */
const distance = (a: readonly number[], b: readonly number[]): number =>
  Math.max(...[0, 1, 2].map((i) => Math.abs(a[i]! - b[i]!)));

/** The root mean square of the samples `a` minus `b` from `from` to `to` (ms, 48 kHz). */
function addedSound(a: Float32Array, b: Float32Array, from: number, to: number): number {
  const first = Math.round((from / 1000) * 48_000);
  const last = Math.round((to / 1000) * 48_000);
  let sum = 0;
  for (let i = first; i < last; i++) sum += ((a[i] ?? 0) - (b[i] ?? 0)) ** 2;
  return Math.sqrt(sum / (last - first));
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await mkdir(screenshotDir, { recursive: true });
  pictures = path.join(launched.tempDir, 'pictures');
  await mkdir(pictures, { recursive: true });
  for (const [name, bytes] of Object.entries(PICTURES)) {
    await writeFile(path.join(pictures, name), bytes);
  }
  await openAutoStudio(launched, syntheticOsuFile('click.wav', 'Auto Test', 4, IDS));
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the elements of the scenes', () => {
  /** Where the player card's picture is (reference pixels), and the card without it there. */
  const INTRO_BOX = { x: 120, y: 820, width: 320, height: 180 };
  const introMiddle = { x: 260, y: 900, width: 40, height: 20 };
  let introScene: Buffer;

  it('are added, drawn, moved and resized on the results while its clip shows', async () => {
    await showScene('results', 'Results');
    const text = await addText('Results of {player} · {acc}% · {status}', 640, 40);
    // The middle of where the picture goes (its box is 320×180), before it is added.
    const middle = { x: 1640, y: 890, width: 40, height: 20 };
    const scene = await stablePixels(middle);
    // The picture arrives after the scene is drawn with it (as it may on a busy computer): it is
    // drawn once it is loaded, though nothing else changes.
    await delayLibraryFiles(1500);
    const banner = await addPicture('Results.png', 1500, 820);
    added.push(text, banner);
    const elements = await savedLayout(page);
    for (const id of [text, banner]) {
      expect(elements.find((element) => element.id === id)?.scenes).toEqual(['results']);
    }
    // The inspector lists the scenes the picture shows in, the results on.
    await page.waitForSelector(
      '[data-studio="inspector"] .studio-scene[data-scene="results"][aria-pressed="true"]',
    );
    expect(
      await page.isVisible(
        '[data-studio="inspector"] .studio-scene[data-scene="gameplay"][aria-pressed="false"]',
      ),
    ).toBe(true);
    await shot('scene-elements-results');

    // The monitor draws the picture over the scene where it is, and the scene again where it was.
    expect((await savedLayout(page)).find((element) => element.id === banner)!.rect).toEqual({
      x: 1500,
      y: 820,
      width: 320,
      height: 180,
    });
    const sceneShows = async () => (await pixelsUnder(middle)).equals(scene);
    await expect.poll(sceneShows, { timeout: 10_000 }).toBe(false);
    await delayLibraryFiles(0);
    await selectLayer(banner);
    await placeElement(page, banner, 1500, 600);
    await expect.poll(sceneShows, { timeout: 10_000 }).toBe(true);

    // Selected and dragged on the monitor (without snapping), and resized in the inspector.
    await selectLayer(text);
    const box = (await page.locator('[data-studio="selection"]').boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // The drag moves the element's clip (its position), not the element's place in the layout.
    // Alt is held once the button is down: Alt in the press picks the layer beneath.
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x + 60, from.y + 80, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect
      .poll(async () => (await positionOfClip(text))[1], { timeout: 10_000 })
      .toBeGreaterThan(40);
    // The press selected the clip: its panel shows; the element's own panel (its box) is one
    // press away.
    await selectElement(page, text);
    await setField('transform-width', 900);
    await waitForElement(text, (element) => element.rect?.width === 900);
    // Still on the results.
    expect(await page.isVisible(`${MONITOR}[data-scene="Results"]`)).toBe(true);
    await shot('scene-elements-results-moved');
    expect(launched.consoleErrors).toEqual([]);
  });

  it('are added to the player card while its clip shows', async () => {
    await showScene('player-card', 'Player card');
    const text = await addText('Now playing {title} [{diff}]', 560, 60);
    introScene = await stablePixels(introMiddle);
    const intro = await addPicture('Intro.png', INTRO_BOX.x, INTRO_BOX.y);
    added.push(text, intro);
    const elements = await savedLayout(page);
    for (const id of [text, intro]) {
      expect(elements.find((element) => element.id === id)?.scenes).toEqual(['playerCard']);
    }
    await page.waitForSelector(
      '[data-studio="inspector"] .studio-scene[data-scene="playerCard"][aria-pressed="true"]',
    );
    await shot('scene-elements-player-card');
    expect(launched.consoleErrors).toEqual([]);
  });

  it('are drawn over the scenes in the preview of the whole video', async () => {
    // The gameplay again, nothing selected, then the whole video from its start: the player card.
    await page.keyboard.press('Escape');
    await page.waitForSelector(`${MONITOR}:not([data-scene])`);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyP');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().playing === true);
    await page.waitForSelector(`${MONITOR}[data-scene="Player card"]`);
    // The picture shows over the card (the preview draws the gameplay's HUD only in the gameplay, not this).
    await expect
      .poll(async () => (await pixelsUnder(introMiddle)).equals(introScene), { timeout: 4000 })
      .toBe(false);
    await shot('scene-elements-preview-player-card');
    // Esc pauses it where it is.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().playing === false);
    // The playhead back into the gameplay, where the next tests expect it: a click on the ruler.
    const ruler = await rulerBox(page);
    const scale = Number(
      await page.locator('[data-studio="lanes"]').getAttribute('data-px-per-ms'),
    );
    await page.mouse.click(ruler.x + 15_000 * scale, ruler.y + ruler.height / 2);
    await page.waitForSelector(`${MONITOR}:not([data-scene])`);
    expect(launched.consoleErrors).toEqual([]);
  });

  it('are drawn the same in every export, and in their scenes only', async () => {
    job = await playerJob(page);
    expect(job.look.assets.map((asset) => asset.name).sort()).toEqual(['Intro.png', 'Results.png']);
    const out = path.join(launched.tempDir, 'out');
    const first = await runExport(page, quickJob(job, out, 'first'));
    expect(first.error).toBeNull();
    const second = await runExport(page, quickJob(job, out, 'second'));
    expect(second.error).toBeNull();
    const drawn = await drawnFrameHashes(page, first);
    expect(await drawnFrameHashes(page, second)).toEqual(drawn);

    const plain = withLayout(job, (layout) => {
      layout.elements = layout.elements.filter((element) => !added.includes(element.id));
    });
    plain.look.assets = [];
    const without: ExportQueueItem = await runExport(page, quickJob(plain, out, 'plain'));
    expect(without.error).toBeNull();
    const plainDrawn = await drawnFrameHashes(page, without);
    expect(plainDrawn.length).toBe(drawn.length);

    const clips = exportedClips(first);
    // Nothing of them outside their scenes…
    const of = tally(first, drawn, plainDrawn);
    for (const name of ['beatmapCard', 'gameplay']) {
      expect(of(name).frames).toBeGreaterThan(FPS);
      expect(of(name).differing).toBe(0);
    }
    // …and in them, faded in and out with the card.
    const files = {
      with: path.join(out, first.fileName),
      without: path.join(out, without.fileName),
    };
    const results = (await savedLayout(page)).find(
      (element) =>
        added.includes(element.id) && element.type === 'image' && element.scenes[0] === 'results',
    )!.rect!;
    expectFadingWithCard({
      job,
      scene: 'results',
      drawn,
      plain: plainDrawn,
      files,
      rect: results,
      rgb: RESULTS_RGB,
    });
    expectFadingWithCard({
      job,
      scene: 'playerCard',
      drawn,
      plain: plainDrawn,
      files,
      rect: INTRO_BOX,
      rgb: INTRO_RGB,
    });

    // A frame of each scene, for the eye.
    await mkdir(framesDir, { recursive: true });
    const extra = process.env.ORD_SCENE_ELEMENT_SHOTS;
    for (const scene of ['playerCard', 'results'] as const) {
      const clip = clips.find((entry) => entry.kind === 'scene' && entry.scene === scene)!;
      const png = path.join(framesDir, `export-${scene}.png`);
      extractFrame(path.join(out, first.fileName), (clip.start + clip.duration / 2) / 1000, png);
      if (extra) await copyFile(png, path.join(extra, `export-${scene}.png`));
    }
  });

  it('show a video of the results at its time there from the first frame, with its sound', async () => {
    const file = path.join(pictures, 'Colours.mp4');
    makeVideo(file, ['-c:v', 'libx264', '-bf', '2', '-pix_fmt', 'yuv420p'], ['-c:a', 'aac']);
    await showScene('results', 'Results');
    const id = await addElement(page, 'video');
    await choosePicture(launched.app, page, file, 'Colours.mp4');
    await placeElement(page, id, 40, 300);
    const rect = (await savedLayout(page)).find((element) => element.id === id)!.rect!;
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const listed = await playerJob(page);
    expect(listed.look.layout.elements.find((entry) => entry.id === id)!.scenes).toEqual([
      'results',
    ]);
    const shown = withLayout(listed, (layout) => {
      const element = layout.elements.find((entry) => entry.id === id)!;
      element.options = { ...element.options, audio: 'mix', volume: 100 };
    });
    // No fade in: the results' first frame shows the video at full opacity.
    const results = shown.look.scenes.results;
    results.template = { ...results.template, inMs: 0 };
    // Nor a crossfade into the results: its first frame is the gameplay alone.
    for (const clip of shown.timeline.video.flatMap((track) => track.clips)) {
      if (clip.kind === 'scene' && clip.scene === 'results') clip.transitionIn = { kind: 'cut' };
    }
    const plain = withLayout(shown, (layout) => {
      layout.elements = layout.elements.filter((entry) => entry.id !== id);
    });
    plain.look.assets = plain.look.assets.filter((asset) => asset.name !== 'Colours.mp4');

    const out = path.join(launched.tempDir, 'out');
    const withVideo = await runExport(page, quickJob(shown, out, 'video'));
    expect(withVideo.error).toBeNull();
    const without = await runExport(page, quickJob(plain, out, 'no-video'));
    expect(without.error).toBeNull();
    const clips = exportedClips(withVideo);
    const of = tally(
      withVideo,
      await drawnFrameHashes(page, withVideo),
      await drawnFrameHashes(page, without),
    );
    for (const name of ['playerCard', 'beatmapCard', 'gameplay']) {
      expect(of(name).frames).toBeGreaterThan(FPS);
      expect(of(name).differing).toBe(0);
    }
    expect(of('results').differing).toBe(of('results').frames);

    // The video's time is the time in the results: from its first frame, and not near the edges
    // of its colours (whose frames last 100 ms).
    const frames = sceneFrames(shown, 'results');
    const picked = [
      frames[0]!,
      ...frames.filter((frame) => {
        const into = frame.sceneTime % SEGMENT_MS;
        return frame.sceneTime < VIDEO_MS * 1.5 && into > 150 && into < 350;
      }),
    ].filter((_, index) => index % 3 === 0);
    expect(picked.length).toBeGreaterThan(4);
    const [x, y] = middleOf(rect);
    for (const { n, sceneTime, alpha } of picked) {
      expect(alpha).toBe(1);
      const colour = COLOURS[Math.floor((sceneTime % VIDEO_MS) / SEGMENT_MS)]![0];
      const rgb = pixelAt(path.join(out, withVideo.fileName), frameSeconds(n), x, y);
      const under = pixelAt(path.join(out, without.fileName), frameSeconds(n), x, y);
      const what = `results frame ${n} at ${Math.round(sceneTime)} ms: ${rgb.join(',')}`;
      expect(colourName(rgb), what).toBe(colour);
      // The video itself, not the scene under it.
      expect(distance(rgb, under), what).toBeGreaterThan(60);
    }

    // Its tone is heard in the results, from their start, and nowhere before them.
    const sound = decodeAudio(path.join(out, withVideo.fileName));
    const silent = decodeAudio(path.join(out, without.fileName));
    const clip = clips.find((entry) => entry.kind === 'scene' && entry.scene === 'results')!;
    expect(addedSound(sound, silent, clip.start + 20, clip.start + 400)).toBeGreaterThan(0.05);
    expect(addedSound(sound, silent, clip.start, clip.start + clip.duration)).toBeGreaterThan(0.05);
    expect(addedSound(sound, silent, 0, clip.start - 20)).toBeLessThan(0.005);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('the tokens of the text in the gameplay', () => {
  it('write the date, the skin, the status and the page, as the thumbnail does', async () => {
    // Back to the gameplay (Esc drops the scene's clip with the selection).
    await page.keyboard.press('Escape');
    await page.waitForSelector(`${MONITOR}:not([data-scene])`);
    const id = await addText('{date} · {skin} · {status} · {beatmap_url}', 360, 980);
    await setField('transform-width', 1200);
    await waitForElement(id, (element) => element.rect?.width === 1200);
    // The skin's name comes with the widgets' sources.
    const values = (await waitForPlayback(page, (now) => (now.text.skin ?? '') !== '')).text;
    // Auto's play is dated the day it is shown.
    expect(values.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(values.status).toBe('FC');
    expect(values.beatmap_url).toBe('https://osu.ppy.sh/beatmapsets/1234#osu/4321');
    expect((await savedLayout(page)).find((element) => element.id === id)?.scenes).toEqual([
      'gameplay',
    ]);
    await shot('scene-elements-gameplay-tokens');

    // Every export of the play is dated the same, with the date shown, wherever it is rendered.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const again = (await playerJob(page)).source;
    if (again.kind !== 'auto' || job.source.kind !== 'auto') throw new Error('Auto plays here');
    expect(again.playedAt).not.toBeNull();
    expect(again.playedAt).toBe(job.source.playedAt);
    expect(again.utcOffset).toBe(job.source.utcOffset);
    expect(zonedDateToken(again.playedAt!, again.utcOffset)).toBe(values.date);

    // The thumbnail's YouTube title writes the same values.
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await page.click('.thumb-insp [data-tab="youtube"]');
    await page.fill('[data-yt="title"]', '{date}|{skin}|{status}|{beatmap_url}');
    await expect
      .poll(() => page.textContent('[data-yt-preview="title"]'))
      .toBe([values.date, values.skin, values.status, values.beatmap_url].join('|'));
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('.playback[data-workspace="video"]');
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('removing the unused files', () => {
  it('keeps those of a layout preset, a project and a thumbnail, and removes the others', async () => {
    // A picture only a layout preset keeps: added, saved in the layout preset, then deleted.
    const kept = await addPicture('Portrait.png', 40, 40);
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    await page.fill('[data-field="layout-preset-name"]', 'With a picture');
    await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
    const inPreset = async (): Promise<StoredLayoutPreset | undefined> =>
      (await invoke(page, 'layoutPresets.list', {})).find(
        (entry: StoredLayoutPreset) => entry.layoutPreset.manifest.name === 'With a picture',
      );
    await expect.poll(inPreset, { timeout: 10_000 }).toBeDefined();
    await selectLayer(kept);
    await page.click('[data-studio="delete-element"]');
    await expect
      .poll(async () => (await savedLayout(page)).some((element) => element.id === kept))
      .toBe(false);
    // A picture only the project keeps, after the layout preset was saved.
    await addPicture('Project.png', 40, 200);
    // A picture only the project's thumbnail keeps.
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await answerImportDialog(launched.app, [path.join(pictures, 'Thumb.png')]);
    await page.click('[data-thumb-add="image"]');
    await savedProjectWhen(page, (saved) =>
      JSON.stringify(saved.project).includes(hashOf('Thumb.png')),
    );
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    // A picture nothing keeps.
    await answerImportDialog(launched.app, [path.join(pictures, 'Loose.png')]);
    await invoke(page, 'dialog.pickAsset', { types: ['png'] });

    // Each is kept by its own source only.
    const storage = JSON.stringify((await savedProject(page)).project);
    expect(storage).not.toContain(hashOf('Portrait.png'));
    expect(storage).toContain(hashOf('Project.png'));
    expect(storage).toContain(hashOf('Thumb.png'));
    expect(storage).not.toContain(hashOf('Loose.png'));
    expect(JSON.stringify((await inPreset())!.layoutPreset)).toContain(hashOf('Portrait.png'));
    expect(JSON.stringify(await invoke(page, 'layoutPresets.list', {}))).not.toContain(
      hashOf('Project.png'),
    );

    // Out of the studio (whose undo history keeps what it could bring back), with every file
    // older than the minutes a file just added is kept for.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    const folder = path.join(launched.tempDir, 'library', 'assets');
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    for (const file of await readdir(folder)) {
      await utimes(path.join(folder, file), hourAgo, hourAgo);
    }

    await page.click('#settings-button');
    await page.waitForSelector('.settings');
    await page.click('[data-category="library"]');
    await page.waitForSelector('[data-setting="unused-files"] [data-unused-files="1"]');
    expect(await page.textContent('[data-setting="unused-files"]')).toMatch(
      /1 file unused · [\d.]+ (?:bytes|KB)/,
    );
    await shot('scene-elements-unused-files', ['.settings']);
    // Cancelled, nothing is removed.
    await page.click('[data-action="remove-unused-files"]');
    await page.waitForSelector('dialog[data-dialog="confirm-remove-unused"][open]');
    await page.click('dialog[data-dialog="confirm-remove-unused"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="confirm-remove-unused"]', {
      state: 'detached',
    });
    // (The project also keeps the results' video.)
    expect(await invoke(page, 'assets.list', {})).toHaveLength(Object.keys(PICTURES).length + 1);
    // Confirmed, the unused one goes.
    await page.click('[data-action="remove-unused-files"]');
    await page.click('dialog[data-dialog="confirm-remove-unused"] [data-action="confirm"]');
    await page.waitForSelector('[data-setting="unused-files"] [data-unused-files="0"]');
    expect(await page.isDisabled('[data-action="remove-unused-files"]')).toBe(true);
    const left = (await invoke(page, 'assets.list', {})).map((file) => file.name).sort();
    expect(left).toEqual(
      [...Object.keys(PICTURES), 'Colours.mp4'].filter((name) => name !== 'Loose.png').sort(),
    );
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    expect(launched.consoleErrors).toEqual([]);
  });
});

describeWithFfmpeg('the elements of the scenes of a play that fails', () => {
  it('are drawn in the beatmap card and the failure card, faded with them, and nowhere else', async () => {
    // The map with the highest HP drain, and a replay that never clicks: it fails.
    const hard = syntheticOsuFile('click.wav', 'Drain', 10);
    const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Drain Song.osz');
    await mkdir(path.dirname(archive), { recursive: true });
    await writeFile(
      archive,
      makeZip([
        { name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Drain].osu', data: hard },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    const replay = path.join(launched.tempDir, 'picked', 'fails.osr');
    await writeFile(
      replay,
      osrFile({
        beatmapMd5: syntheticBeatmapMd5(hard),
        playerName: 'Synthetic Player',
        counts: { miss: 3 },
        frames: Array.from({ length: 300 }, (_, i) => ({ time: i * 25, x: 40, y: 40, buttons: 0 })),
        stableStartFrames: true,
      }),
    );
    await answerImportDialog(launched.app, [archive, replay]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    const failing = async () =>
      (await invoke(page, 'library.listReplays', {})).find(
        (entry) => entry.playerName === 'Synthetic Player',
      );
    await expect.poll(failing, { timeout: 20_000 }).toBeDefined();
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    const beatmap = await difficultyKey(
      page,
      'Synthetic Artist - Synthetic Song (Test Mapper) [Drain].osu',
    );

    // The player card's picture, shown in the beatmap card and the failure card instead.
    const intro = job.look.layout.elements.find(
      (element) =>
        added.includes(element.id) &&
        element.type === 'image' &&
        element.scenes[0] === 'playerCard',
    )!;
    const source = {
      kind: 'replay',
      replayId: (await failing())!.id,
      beatmap,
      utcOffset: 0,
    } as const;
    // When the play fails is what the engine finds: a short export of it says.
    const probe = structuredClone(job);
    probe.source = source;
    probe.output = { ...probe.output, range: { start: 0, end: 500, fadeMs: 0 } };
    const probed = await runExport(
      page,
      quickJob(probe, path.join(launched.tempDir, 'out'), 'probe'),
    );
    expect(probed.error).toBeNull();
    const extent = await exportedExtent(page, probed);
    expect(extent.failTime).not.toBeNull();
    const facts = {
      play: { ...extent },
      previewTime: -1,
      songLength: 8000,
      appears: {},
    };
    // The failure card is shown after the failure effect.
    const FAILURE_WITH_CARD = {
      failure: {
        ...DEFAULT_TIMELINE_RULES.failure,
        card: { ...DEFAULT_TIMELINE_RULES.failure.card, enabled: true },
      },
    };
    const plain = withLayout(
      job,
      (layout) => {
        layout.elements = layout.elements.filter((element) => !added.includes(element.id));
      },
      { facts, rules: FAILURE_WITH_CARD },
    );
    plain.source = source;
    plain.look.assets = [];
    const copy: PlacedElement = {
      ...structuredClone(intro),
      id: 'custom-90',
      scenes: ['beatmapCard', 'failCard'],
    };
    const shown = withLayout(
      plain,
      (layout) => {
        layout.elements.push(copy);
      },
      { facts, rules: FAILURE_WITH_CARD },
    );
    shown.look.assets = job.look.assets.filter((asset) => asset.name === 'Intro.png');

    const out = path.join(launched.tempDir, 'out');
    const first = await runExport(page, quickJob(shown, out, 'failed'));
    expect(first.error).toBeNull();
    const without = await runExport(page, quickJob(plain, out, 'failed-plain'));
    expect(without.error).toBeNull();
    const drawn = await drawnFrameHashes(page, first);
    const plainDrawn = await drawnFrameHashes(page, without);
    expect(plainDrawn.length).toBe(drawn.length);
    const clips = exportedClips(first);
    expect(clips.map(clipName)).toContain('failEffect');
    const of = tally(first, drawn, plainDrawn);
    for (const name of ['playerCard', 'gameplay', 'failEffect']) {
      expect(of(name).frames).toBeGreaterThan(FPS / 2);
      expect(of(name).differing).toBe(0);
    }
    const files = {
      with: path.join(out, first.fileName),
      without: path.join(out, without.fileName),
    };
    for (const scene of ['beatmapCard', 'failCard'] as const) {
      expectFadingWithCard({
        job: shown,
        scene,
        drawn,
        plain: plainDrawn,
        files,
        rect: copy.rect!,
        rgb: INTRO_RGB,
      });
    }
    await mkdir(framesDir, { recursive: true });
    const extra = process.env.ORD_SCENE_ELEMENT_SHOTS;
    for (const scene of ['beatmapCard', 'failCard'] as const) {
      const clip = clips.find((entry) => entry.kind === 'scene' && entry.scene === scene)!;
      const png = path.join(framesDir, `export-failed-${scene}.png`);
      extractFrame(files.with, (clip.start + clip.duration / 2) / 1000, png);
      if (extra) await copyFile(png, path.join(extra, `export-failed-${scene}.png`));
    }
    expect(launched.consoleErrors).toEqual([]);
  });
});
