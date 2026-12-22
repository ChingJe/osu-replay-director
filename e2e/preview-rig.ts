// What the end-to-end tests of the studio's preview share: the time line of the scenarios the
// preview and the export are compared on (cuts between pieces of the play, a part cut out, a play
// in a group over them), how the preview is read through its test hook, and the
// comparison of what the preview draws with what an export of the same project draws.
import { DEFAULT_PLAYFIELD_SEED } from '@ord/core/edit';
import { spawnSync } from 'node:child_process';
import { appendFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_STYLES, CLASSIC_THEME } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { applyEdit } from '@ord/core/edit';
import type {
  EditContext,
  EditTimeline,
  PlayfieldClip,
  PlayFacts,
  TimelineEdit,
} from '@ord/core/edit';
import type { Page } from 'playwright';
import { FFMPEG } from '../test-support/ffmpeg.ts';
import {
  afterExportStart,
  drawnFrameHashes,
  exportedPicture,
  exportEnd,
  hashDrawnFrames,
  keepExportFrames,
  rememberQueuedJobs,
  rememberedJob,
} from './export-run.ts';
import { onHostGpu } from '../test-support/e2e-display.ts';
import { invoke, screenshotDir } from './launch.ts';
import { saveShot } from './shots.ts';
import { spacedBy, untilValue } from './timing.ts';

/** The frame rate the preview and the export are compared at: the video's default. */
const FPS = 60;
export const FRAME_MS = 1000 / FPS;
/** How long of the video is exported (video ms from the start of the play). */
export const SPAN = 14_000;

/** What each scenario shows, by its offset from the start of the play (ms; multiples of 100). */
export const SCENARIOS = [
  { name: 'play', at: 1000 },
  { name: 'group play before the first cut', at: 2500 },
  { name: 'group play at the first cut', at: 3000 },
  { name: 'group with a play in it', at: 4500 },
  { name: 'before the second cut', at: 6700 },
  { name: 'at the second cut', at: 7000 },
  { name: 'after the second cut', at: 7400 },
  { name: 'after the part cut out', at: 10_000 },
  { name: 'before the part cut out', at: 9500 },
  { name: 'play again', at: 12_000 },
] as const;

export type Snapshot = NonNullable<ReturnType<NonNullable<Window['__ordTestPreview']>['snapshot']>>;

export const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => window.__ordTestPreview!.snapshot());

/** Where the preview is, without reading its pixels. */
export const previewStatus = (page: Page): Promise<PreviewStatus> =>
  page.evaluate(() => window.__ordTestPreview!.status());

/** What `previewStatus` gives. */
export type PreviewStatus = ReturnType<NonNullable<Window['__ordTestPreview']>['status']>;

/** Polls `read` every `intervalMs` until `found` accepts what it gives; fails with the last value after `timeout` ms. */
async function pollPreview<T>(
  read: () => Promise<T | null>,
  found: (value: T) => boolean,
  timeout: number,
  intervalMs = 100,
): Promise<T> {
  let last: T | null = null;
  try {
    return await untilValue(
      async () => {
        last = (await read()) ?? last;
        return last;
      },
      (value): value is T => value !== null && found(value),
      { timeoutMs: timeout, intervalMs },
    ).then((value) => value!);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Never matched')) {
      throw new Error(
        `The preview never got there within ${timeout} ms: ${JSON.stringify(last, (key, value) => (key === 'hash' ? undefined : (value as unknown)))}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Waits until the preview's state satisfies `done`, and gives the state then with the canvas's
 * pixels. It polls the cheap status (a long wait for an exact frame must not read the whole
 * canvas back from the graphics card ten times a second, which took longer than the wait itself
 * on a long play) and reads the pixels once at the end; a test whose condition is about the
 * pixels uses `waitForPreviewPixels`.
 */
export async function waitForPreview(
  page: Page,
  done: (state: PreviewStatus) => boolean,
  timeout = 60_000,
  intervalMs = 100,
): Promise<Snapshot> {
  const isFull = (state: PreviewStatus): state is Snapshot => 'hash' in state;
  const state = await pollPreview<PreviewStatus>(
    async () => {
      const status = await page.evaluate(() => window.__ordTestPreview?.status() ?? null);
      // The pixels are read once the status is there; if the preview moved on in between, the
      // state read is one that fails `done` and the wait goes on.
      if (status === null || !done(status)) return status;
      // The hook may be taken down and made again (a lost context) between the two reads.
      return (await page.evaluate(() => window.__ordTestPreview?.snapshot() ?? null)) ?? status;
    },
    (now) => isFull(now) && done(now),
    timeout,
    intervalMs,
  );
  return state as Snapshot;
}

/** Waits until the preview shows the exact frame `frame` (after a seek to it). */
export async function waitForFrame(page: Page, frame: number, timeout = 60_000): Promise<void> {
  await waitForPreview(page, (now) => isExactFrame(now, frame), timeout);
}

const isExactFrame = (now: PreviewStatus, frame: number): boolean =>
  now.exact && now.frame === frame;

/**
 * Waits until the preview has played `ms` more of the video (on the video's own clock, not the
 * wall clock's). It is the proof that time really played: a test that then asserts silence, or
 * the lack of anything, means something only after this. It fails at once when the play stops
 * for good before that, and when the preview's test hook is not mounted.
 */
export async function playedFor(page: Page, ms: number, timeout = 60_000): Promise<void> {
  const mounted = await page.evaluate(() => window.__ordTestPreview !== undefined);
  if (!mounted)
    throw new Error('playedFor: the preview test hook (__ordTestPreview) is not mounted');
  const from = (await previewStatus(page)).time;
  const wanted = from + ms;
  let stoppedSince: number | null = null;
  let last: PreviewStatus | null = null;
  try {
    await untilValue(
      () => previewStatus(page),
      (now) => {
        last = now;
        if (now.time >= wanted) return true;
        stoppedSince = now.playing ? null : (stoppedSince ?? performance.now());
        if (stoppedSince !== null && performance.now() - stoppedSince > 3000)
          throw new Error(
            `playedFor: the play stopped at ${now.time} ms, wanted ${wanted} ms (from ${from} ms + ${ms} ms)`,
          );
        return false;
      },
      { timeoutMs: timeout, intervalMs: 50 },
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Never matched')) {
      const now = last as PreviewStatus | null;
      throw new Error(
        `playedFor: the preview is stuck at ${now?.time} ms, wanted ${wanted} ms (from ${from} ms + ${ms} ms), playing=${now?.playing}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Waits until the sound that was already queued when the preview was paused has been heard, so
 * that a recording of its output holds all of it: the output has been silent for a few blocks,
 * or its worklet no longer runs (the block counter stands still).
 */
export async function previewDrained(page: Page, timeout = 10_000): Promise<void> {
  let before = -1;
  await untilValue(
    () => page.evaluate(() => window.__ordTestPreview!.tap.state()),
    (now) => {
      const standing = now.frame === before;
      before = now.frame;
      return now.quietBlocks >= 5 || standing;
    },
    { timeoutMs: timeout, intervalMs: 100 },
  );
}

/** Like `waitForPreview`, for a condition that reads the canvas's pixels (it reads them on every poll). */
export function waitForPreviewPixels(
  page: Page,
  done: (state: Snapshot) => boolean,
  timeout = 60_000,
): Promise<Snapshot> {
  return pollPreview(
    () => page.evaluate(() => window.__ordTestPreview?.snapshot() ?? null),
    done,
    timeout,
  );
}

/**
 * The preview's pixels at video time `ms`, once the frame is exactly the video's; `timeout` is
 * how long that may take, ms.
 */
export async function previewHash(
  page: Page,
  ms: number,
  timeout = 60_000,
  intervalMs = 100,
): Promise<string> {
  const index = Math.round(ms / FRAME_MS);
  const asked = performance.now();
  await page.evaluate((frame) => window.__ordTestPreview!.seekFrame(frame), index);
  const state = await waitForPreview(page, (now) => isExactFrame(now, index), timeout, intervalMs);
  exactAfterMs.push(performance.now() - asked);
  return state.hash!;
}

/** How long each frame asked for with `previewHash` took to be shown exactly, ms (the quick draw, the wait for the playhead to stand still, and the full draw). */
export const exactAfterMs: number[] = [];

/** How two pictures of the same size differ. */
interface Difference {
  /** How many pixels differ at all, and by how much (levels of 255) the worst does. */
  readonly pixels: number;
  readonly worst: number;
  readonly box: string;
  /** The same box as numbers; null when nothing differs or the sizes do. */
  readonly bounds: Bounds | null;
}

/** A rectangle of pixels, edges included. */
export interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The pixels of a PNG as RGBA bytes (decoded through ffmpeg). */
export function rgba(png: Buffer): Buffer {
  const result = spawnSync(
    FFMPEG,
    ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
    { input: png, maxBuffer: 256 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  return result.stdout;
}

/** The preview's pixels at video time `ms` as RGBA bytes, once the frame is exactly the video's. */
export async function previewPixels(page: Page, ms: number): Promise<Buffer> {
  await previewHash(page, ms);
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  return rgba(Buffer.from(url!.split(',')[1]!, 'base64'));
}

/**
 * How bright the preview's picture at video time `ms` is, once the frame is exactly the video's:
 * the mean of its colour values (0 black to 255 white).
 */
export async function previewLevel(page: Page, ms: number): Promise<number> {
  await previewHash(page, ms);
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  const pixels = rgba(Buffer.from(url!.split(',')[1]!, 'base64'));
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) sum += pixels[i]! + pixels[i + 1]! + pixels[i + 2]!;
  return sum / ((pixels.length / 4) * 3);
}

/** Where and by how much two PNGs of the same size differ (decoded as RGBA through ffmpeg). */
function differenceOf(a: Buffer, b: Buffer): Difference {
  const x = rgba(a);
  const y = rgba(b);
  if (x.length !== y.length)
    return { pixels: Infinity, worst: 255, box: 'sizes differ', bounds: null };
  const width = 1920;
  let pixels = 0;
  let worst = 0;
  let box = { left: Infinity, top: Infinity, right: -1, bottom: -1 };
  for (let i = 0; i < x.length; i += 4) {
    let most = 0;
    for (let k = 0; k < 4; k++) most = Math.max(most, Math.abs(x[i + k]! - y[i + k]!));
    if (most === 0) continue;
    pixels++;
    worst = Math.max(worst, most);
    const pixel = i / 4;
    const px = pixel % width;
    const py = Math.floor(pixel / width);
    box = {
      left: Math.min(box.left, px),
      top: Math.min(box.top, py),
      right: Math.max(box.right, px),
      bottom: Math.max(box.bottom, py),
    };
  }
  return {
    pixels,
    worst,
    box: `(${box.left},${box.top})–(${box.right},${box.bottom})`,
    bounds: pixels === 0 ? null : box,
  };
}

/** The play's facts as the saved time line says them. */
function factsOf(timeline: EditTimeline): PlayFacts {
  const play = timeline.video
    .find((track) => track.id === 'playfield')!
    .clips.find((clip): clip is PlayfieldClip => clip.kind === 'playfield')!;
  return {
    play: {
      start: play.inPoint,
      end: play.outPoint,
      failTime: null,
      clockRate: timeline.clockRate,
    },
    previewTime: -1,
    songLength: 46_000,
    appears: {},
  };
}

/**
 * The time line of the scenarios: the play split in four with a part cut out, and a play in a
 * group of its own over the cuts, scaled and turned.
 */
export function scenarioTimeline(base: EditTimeline): EditTimeline {
  const facts = factsOf(base);
  const ctx: EditContext = {
    styles: BUILTIN_STYLES,
    boxOnStyleChange: () => 'keep',
    keepsAspect: () => false,
    fallbackTheme: CLASSIC_THEME,
    fallbackSkin: DEFAULT_PLAYFIELD_SEED,
    facts,
    frameMs: FRAME_MS,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  };
  let timeline = base;
  const run = (edit: TimelineEdit): void => {
    const result = applyEdit(timeline, edit, ctx);
    if (!result.ok) throw new Error(`${edit.op}: ${result.reason}`);
    timeline = result.timeline;
  };
  const play = () =>
    timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.filter((clip) => clip.kind === 'playfield');
  const start = play()[0]!.start;
  run({ op: 'split', clips: [play()[0]!.id], at: start + 3000, alone: false });
  run({ op: 'split', clips: [play()[1]!.id], at: start + 7000, alone: false });
  run({ op: 'split', clips: [play()[2]!.id], at: start + 10_000, alone: false });
  run({ op: 'split', clips: [play()[3]!.id], at: start + 12_500, alone: false });
  // The part between 10 s and 12.5 s is cut out.
  run({ op: 'rippleDelete', clips: [play()[3]!.id], alone: false });
  // A play of its own in a group of two tracks, over every other track.
  const tracks = timeline.video.length;
  run({ op: 'addTrack', kind: 'video', index: tracks, group: null });
  run({ op: 'addTrack', kind: 'video', index: tracks + 1, group: null });
  const [pip, spare] = timeline.video.slice(-2).map((track) => track.id) as [string, string];
  const source = play()[0]!;
  run({
    op: 'addClip',
    track: pip,
    clip: {
      kind: 'playfield',
      start: start + 2000,
      disabled: false,
      name: null,
      fadeInMs: 0,
      fadeOutMs: 0,
      inPoint: source.inPoint + 12_000,
      outPoint: source.inPoint + 16_000,
      transform: structuredClone(source.transform),
      look: structuredClone(source.look),
    },
  });
  const added = timeline.video.find((track) => track.id === pip)!.clips[0]!;
  run({ op: 'setProperty', clip: added.id, property: 'scale', at: null, value: 0.52 });
  run({ op: 'setProperty', clip: added.id, property: 'rotation', at: null, value: 12 });
  run({ op: 'setProperty', clip: added.id, property: 'position', at: null, value: [420, -250] });
  run({ op: 'group', tracks: [pip, spare], name: 'Corner' });
  return timeline;
}

/** The video time of the first frame of the play of `timeline`. */
export function playStart(timeline: EditTimeline): number {
  return timeline.video
    .find((track) => track.id === 'playfield')!
    .clips.find((clip) => clip.kind === 'playfield')!.start;
}

/** What a comparison of the preview with an export looks at. */
export interface Comparison {
  /** The frames to compare, by their offset from the start of the range (ms). */
  readonly scenarios: readonly { readonly name: string; readonly at: number }[];
  /** How long the range is, ms. */
  readonly span: number;
  /** What a frame may differ by and still count as equal; none by default: bit for bit. */
  readonly tolerance?: { readonly pixels: number; readonly worst: number };
  /** How long the preview may take to show a compared frame exactly, ms; the default of `previewHash` without it. */
  readonly exactWaitMs?: number;
}

/**
 * What the glow of a text drawn with a canvas shadow blur may differ by between the preview and
 * the export. On a real GPU (Windows, or the host GPU under WSL) the two are bit for bit equal;
 * on the software renderer a few pixels of a glow are one level off.
 *
 * The choice is made from the platform and the request for the host GPU, not from the renderer in
 * use: strict assumes that the GPU is in use on Windows and when the host GPU is requested. The
 * e2e preflight warns when the renderer is software; a run on a software renderer (Windows with
 * graphics acceleration off, or a fallback of the host GPU) should use the tolerance.
 */
export function glowTolerance(pixels: number): Pick<Comparison, 'tolerance'> {
  return process.platform === 'win32' || onHostGpu() ? {} : { tolerance: { pixels, worst: 1 } };
}

/**
 * The frames an export of a tight range draws before its first compared frame: three quarters of
 * a second, for what a frame carries from the one before (trails, glow, the order of sprites) and
 * for the motion blur that looks back.
 */
const LEAD_FRAMES = 45;
/** The frames it draws after the last compared frame, for the encoder to finish them. */
const TAIL_FRAMES = 3;

/**
 * The range an export needs to hold the frames of `comparison` when the range starts at `start`:
 * from a few frames before the first compared frame to a few after the last, so that an export does
 * not draw and encode seconds that no compared frame is in. The result is the start of the new
 * range (on the frame grid) and the comparison with the offsets of its scenarios from that start.
 * The caller marks the range and compares with the result.
 */
export function tightRange(
  start: number,
  comparison: Comparison,
): { start: number; comparison: Comparison } {
  const frames = comparison.scenarios.map((scenario) =>
    Math.round((start + scenario.at) / FRAME_MS),
  );
  const first = Math.max(Math.round(start / FRAME_MS), Math.min(...frames) - LEAD_FRAMES);
  const last = Math.max(...frames) + TAIL_FRAMES;
  const tightStart = (first * 1000) / FPS;
  const kept = Math.min(last - first, Math.round(comparison.span / FRAME_MS));
  return {
    start: tightStart,
    comparison: {
      ...comparison,
      span: (kept * 1000) / FPS,
      scenarios: comparison.scenarios.map((scenario) => ({
        ...scenario,
        at: start + scenario.at - tightStart,
      })),
    },
  };
}

/** The scenarios of the time line `scenarioTimeline` makes. */
const SCENARIO_COMPARISON: Comparison = { scenarios: SCENARIOS, span: SPAN };

/**
 * The first moment at or after `ms` that is on the frame grid, as the export dialog puts the start of a range on it.
 */
export function onFrameGrid(ms: number): number {
  return (Math.ceil(ms / FRAME_MS - 1e-6) * 1000) / FPS;
}

/**
 * Exports the part of the project the studio has open from `start` for `comparison.span` ms (In
 * to Out: its marks are set by the caller) and compares every scenario's frame with what the
 * preview draws of it: bit for bit. Resolves to the scenarios whose frames differ, with how many
 * frames were bit for bit the export's.
 */
export async function comparePreviewWithExport(
  page: Page,
  start: number,
  comparison: Comparison = SCENARIO_COMPARISON,
): Promise<{
  unequal: string[];
  identical: number;
  /** Where each frame that differs at all differs, by its scenario's name (null when the sizes differ). */
  differing: { scenario: string; bounds: Bounds | null }[];
  /** The job the export was queued with (the queue no longer keeps it once the export ended). */
  job: ExportJob;
}> {
  const { scenarios, span } = comparison;
  const first = Math.round(start / FRAME_MS);
  const compared = scenarios.map(
    (scenario) => Math.round((start + scenario.at) / FRAME_MS) - first,
  );
  await keepExportFrames(page, compared);
  await hashDrawnFrames(page, compared);
  await rememberQueuedJobs(page);
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('[data-segmented="export-range"] [data-value="marks"]');
  await page.click('#export-start');
  const warned = await afterExportStart(page);
  try {
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  } catch (error) {
    const shown = await page.textContent('dialog[data-dialog="export"]');
    await page.screenshot({ path: path.join(screenshotDir, 'preview-export-dialog.png') });
    throw new Error(`The export dialog stayed open (offline dialog ${warned}): ${shown}`, {
      cause: error,
    });
  }
  const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
  const job = await rememberedJob(page, queued.id);
  const { range } = job.output;
  // The marks are on the frame grid, which is where the sum `start + span` is, to a rounding error.
  if (
    range === null ||
    Math.abs(range.start - start) > 1e-3 ||
    Math.abs(range.end - (start + span)) > 1e-3
  ) {
    throw new Error(`The job exports ${JSON.stringify(range)}`);
  }
  const item = await exportEnd(page, queued.id);
  if (item.state !== 'done') throw new Error(`The export ended ${item.state}: ${item.error}`);
  const exported = await drawnFrameHashes(page, item);
  if (compared.some((index) => typeof exported[index] !== 'string'))
    throw new Error(`The export did not draw every frame compared: ${compared.join(', ')}`);
  const unequal: string[] = [];
  const differing: { scenario: string; bounds: Bounds | null }[] = [];
  let identical = 0;
  for (const scenario of scenarios) {
    const ms = start + scenario.at;
    const hash = await previewHash(page, ms, comparison.exactWaitMs);
    const index = Math.round(ms / FRAME_MS);
    if (hash === exported[index - first]) identical++;
    else {
      // What the two drew: where and by how much they differ.
      const url = await page.evaluate(() => window.__ordTestPreview!.png());
      const mine = Buffer.from(url!.split(',')[1]!, 'base64');
      const theirs = await exportedPicture(page, item, index - first);
      const name = `preview-differs-${index}`;
      await writeFile(path.join(screenshotDir, `${name}-preview.png`), mine);
      await writeFile(path.join(screenshotDir, `${name}-export.png`), theirs);
      const difference = differenceOf(mine, theirs);
      const line = `${scenario.name} (frame ${index}): ${difference.pixels} pixels differ by up to ${difference.worst} within ${difference.box}`;
      console.info(line);
      await appendFile(path.join(screenshotDir, 'preview-differences.txt'), `${line}\n`);
      differing.push({ scenario: scenario.name, bounds: difference.bounds });
      const allowed = comparison.tolerance ?? { pixels: 0, worst: 0 };
      if (difference.pixels > allowed.pixels || difference.worst > allowed.worst) {
        unequal.push(`${scenario.name} (frame ${index}): ${line}`);
      }
    }
    await saveShot(page, `preview-${scenario.name.replaceAll(' ', '-')}`);
  }
  return { unequal, identical, differing, job };
}

/**
 * Drags the cap of the fader of the mixer track `trackId` down `pixels` slowly (a pixel every
 * `everyMs`), as a person does, and lets it go. The fader's value reaches the preview in small
 * steps all along, so that a measure of the mix is started again and again while it plays.
 */
export async function dragFaderSlowly(
  page: Page,
  trackId: string,
  pixels: number,
  everyMs: number,
): Promise<void> {
  const cap = page.locator(`[data-fader="track-${trackId}"] .mx-fader__cap`);
  const box = (await cap.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let k = 1; k <= pixels; k++) {
    await page.mouse.move(x, y + k);
    await spacedBy(everyMs);
  }
  await page.mouse.up();
}
