// The pictures of default projects, frame by frame, recorded once and compared later.
//
// Each case (`frame-baselines/cases.json` in the local data folder) is a real replay (or Auto)
// opened in the studio as the app makes its project, and exported through the export dialog's own
// job. A few stretches of the video are drawn (the head up to a few seconds into the play, around
// the failure, a regular sample of the play, and the tail with the results) and the hash of every
// frame's pixels, read back before encoding, is kept; so is the mix plan of the whole video.
//
//   ORD_FRAME_BASELINE=record    writes `frame-baselines/<case>.json` and `<case>.mixplan.json`;
//                                a case that has a baseline is refused unless
//                                ORD_FRAME_OVERWRITE=1
//   ORD_FRAME_BASELINE=compare   draws the same stretches and compares; every frame must be the
//                                same, and so must the frame count, the length of the video and
//                                the sound cues and media cues of the mix plan, except that
//                                frames in an allowed span may differ: ORD_FRAME_ALLOW=baseline
//                                allows the spans recorded with the baseline (the joins and the
//                                cards' entrances and exits of the project as it was then), and
//                                ORD_FRAME_ALLOW_FILE=<json> adds spans (see `parseExtraSpans`)
//   ORD_FRAME_SHORTER=a:60       the video of case `a` may have 60 frames fewer than the baseline's,
//                                if the baseline's last 60 are one picture (nothing drawn); the mix
//                                plan's length may be shorter too
//   ORD_FRAME_CASES=a,b          only these cases (an unknown id is an error)
//   ORD_FRAME_PLAYBACK='{"ignoreBeatmapSkin":false}'
//                                Playback settings (JSON object, on/off and numeric) stored in
//                                the app of every case before its project is made: a change of a
//                                default can be told from any other by drawing with the old values
//                                stored
//   ORD_FRAME_MIXPLAN=strict     the rest of the mix plan (the song, the fades) must
//                                be the same too; it is only told otherwise
//
// `scripts/frame-compare.mjs` runs both steps in one go: it records a base commit in a temporary
// worktree and compares this checkout against that, so the baselines cannot be stale.
//
// Without ORD_FRAME_BASELINE the suite is skipped. The hashes depend on the renderer that drew
// them, so a baseline is only compared where it was recorded (run both with ORD_E2E_GPU=1 or both
// without). The pictures of the frames that differ go to `test-results/e2e/default-frames`.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, ExportQueueItem } from '@ord/core';
import { playfieldClipsOf, timelineEnd } from '@ord/core/edit';
import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { playReplayPath, stableSongsFolder } from '../test-support/plays-manifest.ts';
import { cutEveryTrack } from '../test-support/timeline-plan.ts';
import {
  drawnFrameHashes,
  hashDrawnFrames,
  exportedExtent,
  exportedPicture,
  exportEnd,
  importRealPlays,
  keepExportFrames,
  queuedJob,
  renderWindowOf,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import type { ImportedPlay } from './export-run.ts';
import {
  assertCanRecord,
  compareMixPlans,
  compareWindow,
  countBySpan,
  frameCountOf,
  frameWindows,
  isIdleTail,
  landmarksOf,
  mixPlanFile,
  parseExtraSpans,
  parsePlayback,
  parseShorter,
  pictureFrames,
  readBaseline,
  readCases,
  writeBaselineThumbnail,
  sameDuration,
  volatileSpans,
  windowRange,
  windowsContain,
  windowsWithin,
  writeBaseline,
  writeBaselineScreen,
  screenProblems,
} from './frame-baseline.ts';
import type {
  CaseBaseline,
  FrameCase,
  FrameWindow,
  HashedWindow,
  Span,
  SpanCount,
  WindowDifference,
} from './frame-baseline.ts';
import {
  FRAME_BOARDS,
  exportedThumbnailHash,
  expectProjectOpened,
  expectThemes,
  putProjectFile,
} from './frame-project-file.ts';
import { importLocalSkins, giveSecondPartSkin } from './frame-skins.ts';
import { prepareScreen, screenPictures } from './frame-screen.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { invoke, launchApp, screenshotDir } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio, openReplayStudio } from './studio-elements.ts';
import { patchSavedProject, savedProject } from './saved.ts';

const MODE = process.env.ORD_FRAME_BASELINE;
const ALLOW_BASELINE_SPANS = process.env.ORD_FRAME_ALLOW === 'baseline';
const STRICT_MIX_PLAN = process.env.ORD_FRAME_MIXPLAN === 'strict';
const OVERWRITE = process.env.ORD_FRAME_OVERWRITE === '1';
const ALLOW_FILE = process.env.ORD_FRAME_ALLOW_FILE;
const SHORTER = parseShorter(process.env.ORD_FRAME_SHORTER);
/** Playback settings stored before each case's project is made (ORD_FRAME_PLAYBACK). */
const PLAYBACK = parsePlayback(process.env.ORD_FRAME_PLAYBACK);
const ONLY = process.env.ORD_FRAME_CASES?.split(',').map((id) => id.trim());
/**
 * A colour ORD_FRAME_CONTROL_ACCENT=#rrggbb sets as the accent of the results card of each
 * case after its project is opened: a control run, which must differ from the baseline (a compare
 * that cannot tell one clip's accent apart would pass for nothing). Only cases that open a
 * project file can take it.
 */
const CONTROL_ACCENT = process.env.ORD_FRAME_CONTROL_ACCENT;
if (CONTROL_ACCENT !== undefined && !/^#[0-9a-f]{6}$/i.test(CONTROL_ACCENT)) {
  throw new Error(
    `ORD_FRAME_CONTROL_ACCENT must be a colour like #ff00aa, not "${CONTROL_ACCENT}"`,
  );
}
/**
 * A skin id ORD_FRAME_CONTROL_SKIN=builtin:flat sets as the skin of the last playfield clip of
 * each case after its project is opened: a control run, which must differ from the baseline (a
 * compare that cannot tell one clip's skin apart would pass for nothing). Only cases that open a
 * project file can take it.
 */
const CONTROL_SKIN = process.env.ORD_FRAME_CONTROL_SKIN;
/**
 * Frame numbers whose pictures are kept as well (ORD_FRAME_PICTURES=9041,9042), in a stretch that
 * differs and in one that does not: the pictures of two builds of the same frames can then be set
 * side by side.
 */
const EXTRA_PICTURES = (process.env.ORD_FRAME_PICTURES ?? '')
  .split(',')
  .map((frame) => Number(frame.trim()))
  .filter((frame) => Number.isInteger(frame) && frame >= 0);

/** Drawing a case's stretches takes minutes on a software renderer. */
const CASE_TIMEOUT = 1_800_000;
/** How many pictures of the frames that differ are kept for each stretch. */
const PICTURES_PER_WINDOW = 12;
const OUT_DIR = path.join(screenshotDir, 'default-frames');

const DIALOG = 'dialog[data-dialog="export"][open]';

/** What the render window's test hook holds of an export that has got as far as its audio. */
interface PlanFacts {
  readonly mixPlan: unknown;
  readonly durationMs: number;
}

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let videos: string;
/** The WebGL renderer the render window draws with (read once an export has run). */
let renderer = '';

function selectedCases(): FrameCase[] {
  const file = LOCAL_FILES.frameBaselineCases.path;
  if (file === null) return [];
  const { cases } = readCases(file);
  const unknown = ONLY?.filter((id) => !cases.some((c) => c.id === id)) ?? [];
  if (unknown.length > 0) throw new Error(`ORD_FRAME_CASES names no case: ${unknown.join(', ')}`);
  const chosen = cases.filter((c) => ONLY === undefined || ONLY.includes(c.id));
  // A run that compares nothing must not pass.
  if (chosen.length === 0) throw new Error(`No case to run in ${file}`);
  return chosen;
}

/** The WebGL renderer string of the render window (the picture of a frame depends on it). */
async function rendererOf(): Promise<string> {
  return renderWindowOf(page).evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'no WebGL 2';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(
      info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    );
  });
}

/** Queues the dialog's job for the open studio, cancels it at once, and returns the job. */
async function jobOfStudio(name: string): Promise<ExportJob> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector(DIALOG);
  await page.fill('[data-export-name]', name);
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const item = (await invoke(page, 'export.queue', {})).items.at(-1)!;
  await invoke(page, 'export.cancel', { id: item.id });
  await exportEnd(page, item.id);
  await invoke(page, 'export.remove', { ids: [item.id] });
  return structuredClone(queuedJob(item));
}

/** `job` as the case wants it exported: its size, rate and blur, its failure effect, a fresh name. */
function caseJob(job: ExportJob, c: FrameCase): ExportJob {
  const copy = structuredClone(job);
  const { width, height, fps, motionBlur } = c.video;
  copy.video = {
    ...copy.video,
    width,
    height,
    fps,
    motionBlur: motionBlur
      ? { enabled: true, ...motionBlur }
      : { ...copy.video.motionBlur, enabled: false },
  };
  copy.output = { folder: videos, fileNameTemplate: c.id, range: null };
  if (c.failureStyle) {
    for (const track of copy.timeline.video) {
      for (const clip of track.clips) if (clip.kind === 'fail') clip.style = c.failureStyle;
    }
  }
  return copy;
}

/**
 * Queues `job` (the whole video) and waits until the render window has planned its sound; then
 * cancels it: the plan and the video's length are all this wants, and the pictures take longer.
 */
async function planOf(
  job: ExportJob,
): Promise<PlanFacts & { extent: Awaited<ReturnType<typeof exportedExtent>> }> {
  // The render window keeps the plan only when it is asked to (a plan is large).
  await page.evaluate(() => localStorage.setItem('ordTestKeepMixPlan', '1'));
  try {
    return await planOfQueued(job);
  } finally {
    await page.evaluate(() => localStorage.removeItem('ordTestKeepMixPlan'));
  }
}

async function planOfQueued(
  job: ExportJob,
): Promise<PlanFacts & { extent: Awaited<ReturnType<typeof exportedExtent>> }> {
  const queued = await invoke(page, 'export.enqueue', { job });
  const found = await untilValue(
    async () => {
      const state = (await invoke(page, 'export.queue', {})).items.find((i) => i.id === queued.id);
      if (!state || state.state === 'failed') {
        throw new Error(`The plan run failed: ${state?.error}`);
      }
      return planFactsOf(queued.id);
    },
    (facts) => facts !== null,
    { timeoutMs: 300_000, intervalMs: 250 },
  ).catch((error: unknown) => {
    if (error instanceof Error && error.message.startsWith('Never matched')) {
      throw new Error('The render window made no mix plan in time', { cause: error });
    }
    throw error;
  });
  const item = await cancel(queued.id);
  const extent = await exportedExtent(page, item);
  return { ...found!, extent };
}

async function planFactsOf(id: string): Promise<PlanFacts | null> {
  try {
    return await renderWindowOf(page).evaluate((job) => {
      const found = window.__ordTestExports?.exports[job];
      return found?.mixPlan === undefined
        ? null
        : { mixPlan: found.mixPlan, durationMs: found.durationMs };
    }, id);
  } catch {
    // The render window is not there yet.
    return null;
  }
}

async function cancel(id: string): Promise<ExportQueueItem> {
  await invoke(page, 'export.cancel', { id });
  return exportEnd(page, id);
}

/** Draws `window` of `job`'s video; resolves to the hash of each frame and the item. */
async function drawWindow(
  job: ExportJob,
  window: FrameWindow,
  name: string,
): Promise<{ hashes: string[]; item: ExportQueueItem }> {
  const range = windowRange(window, job.video.fps);
  const item = await runExport(page, {
    ...job,
    output: { ...job.output, fileNameTemplate: name, range: { ...range } },
  });
  expect(item.error, `${name} failed`).toBeNull();
  const hashes = await drawnFrameHashes(page, item);
  await rm(videoFile(videos, item), { force: true });
  expect(hashes.length, `${name}: frames drawn`).toBe(window.end - window.first);
  return { hashes, item };
}

/**
 * Cuts the video time `[startMs, endMs)` out of every track of the studio's play, as the user
 * would with the razor and a ripple delete on each track: the playfield, the HUD, the widgets,
 * the background, the sounds, and what comes after on the cards track. The studio has no edit
 * for all tracks at once yet, so the project is cut with the editor's own edits, written to the
 * saved project, and the play opened again on it.
 */
async function cutOut(
  startMs: number,
  endMs: number,
  fps: number,
  reopen: () => Promise<void>,
): Promise<EditTimeline> {
  const { project } = await savedProject(page);
  const timeline = project.timeline;
  const { playExtent, clockRate } = timeline;
  const facts = {
    play: { start: playExtent.start, end: playExtent.end, failTime: null, clockRate },
    previewTime: -1,
    songLength: 3_600_000,
    appears: {},
  };
  const cut = cutEveryTrack(timeline, { facts, frameMs: 1000 / fps }, startMs, endMs);
  await patchSavedProject(page, (saved) => {
    saved.timeline = cut;
  });
  await reopen();
  const now = (await savedProject(page)).project.timeline;
  expect(timelineEnd(now), 'the cut shortened the video').toBeCloseTo(
    timelineEnd(timeline) - (endMs - startMs),
    3,
  );
  return timeline;
}

/** Sets the skin of the last playfield clip of the open project, as the inspector's Skin row does. */
async function changeLastPlayfieldSkin(skinId: string): Promise<void> {
  const clips = playfieldClipsOf((await savedProject(page)).project.timeline);
  const last = clips.at(-1);
  if (last === undefined) throw new Error('The project has no playfield clip');
  const edit: TimelineEdit = { op: 'setPlayfieldLook', clips: [last.id], patch: { skinId } };
  const refused = await page.evaluate((e) => window.__ordTestEdit!(e), edit);
  expect(refused, 'the skin edit').toBeNull();
  // A skin that changes what the playback is loaded with loads it again: wait for that to start
  // (nothing starts when only a later clip's skin changed), then for it to be ready.
  await page
    .waitForSelector('.playback[data-state="loading"]', { timeout: 5000 })
    .catch(() => undefined);
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 120_000 });
}

/** Sets the accent of the results card of the open project, as the inspector's accent row does. */
async function changeResultsCardAccent(accent: string): Promise<void> {
  const { timeline } = (await savedProject(page)).project;
  const card = timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'scene' && clip.scene === 'results');
  if (card === undefined) throw new Error('The project has no results card');
  const edit: TimelineEdit = {
    op: 'setThemeItem',
    clips: [card.id],
    item: 'accent',
    value: accent,
  };
  const refused = await page.evaluate((e) => window.__ordTestEdit!(e), edit);
  expect(refused, 'the accent edit').toBeNull();
}

/** Opens the case's project in the studio, with the layout preset and the cut it asks for. */
async function prepareStudio(c: FrameCase): Promise<void> {
  if (c.introMusic || c.exportAccent || PLAYBACK !== null) {
    // The page reads its settings when it loads: the project is made with the song under the cards,
    // the accent of the export settings and the playback settings the run asks for.
    await invoke(page, 'settings.writePortable', {
      settings: {
        ...(PLAYBACK === null ? {} : { playback: PLAYBACK }),
        export: {
          ...(c.exportAccent ? { accent: c.exportAccent } : {}),
          ...(c.introMusic ? { timeline: { intro: { music: c.introMusic } } } : {}),
        },
      },
    });
    await page.reload();
    await page.waitForSelector('#beatmap-sets, #library', { timeout: 60_000 });
  }
  // The library's import button is on the screen before the play is opened.
  const skinIds = c.skins === undefined ? [] : await importLocalSkins(launched, c.skins);
  let imported: ImportedPlay | null = null;
  if (c.play.kind === 'auto') {
    await openAutoStudio(launched);
  } else {
    [imported = null] = await importRealPlays(launched, [
      {
        replayFile: playReplayPath(c.play.replayFile),
        beatmapFile: path.join(stableSongsFolder(), c.play.osuPath),
      },
    ]);
    await openReplayStudio(page, imported!);
  }
  if (CONTROL_SKIN !== undefined && c.projectFile === undefined) {
    throw new Error(
      `${c.id}: ORD_FRAME_CONTROL_SKIN needs a case that opens a project file (select cases with ORD_FRAME_CASES)`,
    );
  }
  if (CONTROL_ACCENT !== undefined && c.projectFile === undefined) {
    // A control that is silently skipped would pass for a comparison that cannot tell.
    throw new Error(
      `${c.id}: ORD_FRAME_CONTROL_ACCENT needs a case that opens a project file (select cases with ORD_FRAME_CASES)`,
    );
  }
  if (c.skins !== undefined && c.projectFile === undefined) {
    throw new Error(`${c.id}: skins need a project file`);
  }
  if (c.projectFile !== undefined) {
    const play = imported;
    if (play === null) throw new Error(`${c.id}: a project file needs a replay`);
    await putProjectFile(page, launched, c.projectFile, skinIds[0]);
    await openReplayStudio(page, play);
    await expectProjectOpened(page, c.projectFile);
    if (c.expectTheme !== undefined) await expectThemes(page, c.expectTheme);
    if (skinIds[1] !== undefined) await giveSecondPartSkin(page, skinIds[1]);
    if (CONTROL_ACCENT !== undefined) await changeResultsCardAccent(CONTROL_ACCENT);
    if (CONTROL_SKIN !== undefined) await changeLastPlayfieldSkin(CONTROL_SKIN);
  }
  if (c.layoutPreset) {
    await page.click('[data-tab="layouts"]');
    await page.click(`[data-layout-preset="${c.layoutPreset}"]`);
    await page.waitForSelector(`[data-layout-preset="${c.layoutPreset}"][aria-pressed="true"]`);
  }
  if (c.cut) {
    const play = imported;
    if (play === null) throw new Error(`${c.id}: a cut needs a replay`);
    uncutTimeline = await cutOut(c.cut.startMs, c.cut.endMs, c.video.fps, () =>
      openReplayStudio(page, play),
    );
  }
  if (c.screen) await prepareScreen(page, c.screen);
}

/** The time line of the case being run before its cut was made; null for a case without a cut. */
let uncutTimeline: EditTimeline | null = null;

/** `job` without the element tracks (the HUD, the widgets, the user's own): the cards and the picture. */
function withoutElements(job: ExportJob, timeline: EditTimeline): ExportJob {
  const copy = structuredClone({ ...job, timeline });
  for (const track of copy.timeline.video) {
    if (track.clips.some((clip) => clip.kind === 'element')) track.disabled = true;
  }
  return copy;
}

/**
 * What makes the frames of a cut case's results card safe to let differ from the baseline: the
 * baseline was made when only some tracks were cut, so HUD clips ran on over the card. With every
 * element track left out, the frames of the card in the cut project must be those of the same
 * card in the project before the cut (a whole number of frames later), bit for bit.
 */
async function checkCutResultsCard(
  c: FrameCase,
  job: ExportJob,
  uncut: EditTimeline,
): Promise<void> {
  const cut = c.cut!;
  const fps = c.video.fps;
  const gapMs = cut.endMs - cut.startMs;
  const results = (timeline: EditTimeline) =>
    timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'scene' && clip.scene === 'results')!;
  const now = results(job.timeline);
  const before = results(uncut);
  expect(before.start - now.start, 'the cut moved the results back by its length').toBeCloseTo(
    gapMs,
    3,
  );
  const shift = Math.round((gapMs * fps) / 1000);
  expect((shift * 1000) / fps, 'the cut is a whole number of frames').toBeCloseTo(gapMs, 6);
  // From the end of the card's entrance to the start of its exit.
  const first = Math.ceil(((now.start + 800) * fps) / 1000);
  const end = Math.ceil(((now.start + (now as { duration: number }).duration - 400) * fps) / 1000);
  const a = await drawWindow(
    withoutElements(job, job.timeline),
    { why: 'results card, cut', first, end },
    `${c.id}-card-cut`,
  );
  const b = await drawWindow(
    withoutElements(job, uncut),
    { why: 'results card, uncut', first: first + shift, end: end + shift },
    `${c.id}-card-uncut`,
  );
  const unequal = a.hashes.flatMap((hash, n) => (hash === b.hashes[n] ? [] : [first + n]));
  console.info(
    `${c.id}: results card without elements, frames ${first}–${end - 1} of the cut video against ` +
      `${first + shift}–${end + shift - 1} of the uncut one: ${a.hashes.length - unequal.length} of ` +
      `${a.hashes.length} equal`,
  );
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(
    path.join(OUT_DIR, `${c.id}-results-card-check.json`),
    JSON.stringify({
      cutFrames: [first, end],
      uncutFrames: [first + shift, end + shift],
      frames: a.hashes.length,
      equal: a.hashes.length - unequal.length,
    }),
  );
  expect(
    unequal,
    `${c.id}: frames of the results card that differ from the uncut project's`,
  ).toEqual([]);
}

/** What one case did, for the report. */
interface CaseReport {
  readonly id: string;
  readonly frames: number;
  readonly hashedFrames: number;
  readonly seconds: number;
  readonly differing: number;
  readonly outside: number;
  /** For each allowed span, how many frames in it differ from the baseline. */
  readonly spans: readonly SpanCount[];
  readonly mixPlan: string;
}

const reports: CaseReport[] = [];

/** Records `c` (the hashes of its windows and its mix plan) in the baseline folder. */
async function record(
  c: FrameCase,
  job: ExportJob,
  plan: PlanFacts & { extent: CaseBaseline['extent'] },
) {
  const fps = c.video.fps;
  const landmarks = landmarksOf(job, plan.durationMs, c.cut?.startMs ?? null);
  const wanted = frameWindows(landmarks, fps, c.windows);
  // A cut must lie in frames that are hashed, or the baseline says nothing of what the cut makes.
  if (c.cut && !windowsContain(wanted, Math.round((c.cut.startMs * fps) / 1000))) {
    throw new Error(`${c.id}: the cut at ${c.cut.startMs} ms is in no hashed window`);
  }
  const windows: HashedWindow[] = [];
  for (const window of wanted) {
    const { hashes } = await drawWindow(job, window, `${c.id}-${window.first}`);
    windows.push({ why: window.why, first: window.first, hashes });
  }
  expect(windows.length, `${c.id}: windows recorded`).toBeGreaterThan(0);
  renderer = await rendererOf();
  const baseline: CaseBaseline = {
    format: 'osu-replay-director/frame-baseline',
    version: 1,
    id: c.id,
    renderer,
    video: c.video,
    durationMs: plan.durationMs,
    frameCount: frameCountOf(plan.durationMs, fps),
    extent: plan.extent,
    volatile: volatileSpans(job),
    windows,
  };
  await writeBaseline(baseline, plan.mixPlan);
  return { baseline, differing: 0, outside: 0, spans: [], mixPlan: 'recorded' };
}

/** The spans that may differ: the baseline's when asked, and those of the file when there is one. */
async function allowedSpans(baseline: CaseBaseline): Promise<Span[]> {
  const spans: Span[] = ALLOW_BASELINE_SPANS ? [...baseline.volatile] : [];
  if (ALLOW_FILE) spans.push(...parseExtraSpans(await readFile(ALLOW_FILE, 'utf8'), baseline.id));
  return spans;
}

/** Draws the windows of `baseline` again and compares; keeps the pictures of the frames that differ. */
async function compare(job: ExportJob, plan: PlanFacts, baseline: CaseBaseline) {
  renderer = await rendererOf();
  expect(renderer, 'the renderer the baseline was recorded with').toBe(baseline.renderer);
  const fps = baseline.video.fps;
  const frames = frameCountOf(plan.durationMs, fps);
  // The frames the video lost: none, unless the batch names how many (ORD_FRAME_SHORTER) and the
  // baseline's last frames were an idle stretch of one picture, which the baseline's own length
  // kept alive after the last clip that draws.
  const lost = baseline.frameCount - frames;
  expect(lost, 'the number of frames the video lost against the baseline').toBe(
    SHORTER.get(baseline.id) ?? 0,
  );
  if (lost === 0) {
    expect(
      sameDuration(plan.durationMs, baseline.durationMs),
      `the video length: ${plan.durationMs} ms, recorded ${baseline.durationMs} ms (1e-6 ms allowed)`,
    ).toBe(true);
  } else {
    const last = baseline.windows.at(-1)!;
    expect(last.first + last.hashes.length, 'the recorded windows reach the last frame').toBe(
      baseline.frameCount,
    );
    expect(isIdleTail(last.hashes, lost), `the last ${lost} recorded frames are one picture`).toBe(
      true,
    );
    // The video is shorter by exactly the lost frames.
    expect(
      sameDuration(baseline.durationMs - plan.durationMs, (lost * 1000) / fps),
      `the video is shorter by the ${lost} lost frames (${baseline.durationMs} ms to ${plan.durationMs} ms)`,
    ).toBe(true);
  }
  expect(baseline.windows.length, 'windows in the baseline').toBeGreaterThan(0);
  const allowed = await allowedSpans(baseline);
  if (allowed.length > 0) {
    console.info(
      `${baseline.id}: frames may differ in: ${allowed.map((s) => `${s.why} [${s.startMs}, ${s.endMs})`).join('; ')}`,
    );
  }
  const differences: WindowDifference[] = [];
  for (const recorded of windowsWithin(baseline.windows, frames)) {
    const window: FrameWindow = {
      why: recorded.why,
      first: recorded.first,
      end: recorded.first + recorded.hashes.length,
    };
    const { hashes } = await drawWindow(job, window, `${baseline.id}-${window.first}`);
    const difference = compareWindow(recorded, hashes, fps, allowed);
    differences.push(difference);
    const asked = EXTRA_PICTURES.some((frame) => frame >= window.first && frame < window.end);
    if (difference.frames.length > 0 || asked) {
      await keepPictures(job, window, difference, baseline.id, allowed, fps);
    }
  }
  const mixPlan = compareMixPlans(
    JSON.parse(await readFile(mixPlanFile(baseline.id), 'utf8')) as unknown,
    plan.mixPlan,
    lost > 0 ? (lost * 1000) / fps : null,
  );
  if (mixPlan.hard !== null || mixPlan.soft !== null) {
    await mkdir(OUT_DIR, { recursive: true });
    await writeFile(
      path.join(OUT_DIR, `${baseline.id}.mixplan.json`),
      JSON.stringify(plan.mixPlan),
    );
  }
  const differing = differences.reduce((sum, d) => sum + d.frames.length, 0);
  const outside = differences.reduce((sum, d) => sum + d.outside.length, 0);
  const spans = countBySpan(differences, fps, allowed);
  for (const span of spans) {
    console.info(
      `${baseline.id}: ${span.differing} differing frames in [${span.startMs.toFixed(1)}, ${span.endMs.toFixed(1)}): ${span.why.slice(0, 70)}`,
    );
  }
  for (const d of differences) {
    if (d.frames.length > 0) {
      console.info(
        `${baseline.id} ${d.why}: ${d.frames.length} frames differ ` +
          `(${d.outside.length} outside the allowed spans), from frame ${d.frames[0]}`,
      );
    }
  }
  expect(
    differences.flatMap((d) => d.outside.map((frame) => `${d.why}:${frame}`)),
    `${baseline.id}: frames that differ outside the allowed spans`,
  ).toEqual([]);
  expect(
    mixPlan.hard,
    `${baseline.id}: sound cues, media cues or length of the mix plan`,
  ).toBeNull();
  if (STRICT_MIX_PLAN) expect(mixPlan.soft, `${baseline.id}: rest of the mix plan`).toBeNull();
  return {
    baseline,
    differing,
    outside,
    spans,
    mixPlan: mixPlan.soft === null ? 'same' : `differs at ${mixPlan.soft}`,
  };
}

/** Draws the window again with the frames to look at kept, and writes their pictures. */
async function keepPictures(
  job: ExportJob,
  window: FrameWindow,
  difference: WindowDifference,
  id: string,
  allowed: readonly Span[],
  fps: number,
): Promise<void> {
  const frames = [
    ...new Set([
      ...pictureFrames(difference.frames, fps, allowed, PICTURES_PER_WINDOW),
      ...EXTRA_PICTURES.filter((frame) => frame >= window.first && frame < window.end),
    ]),
  ].sort((a, b) => a - b);
  await keepExportFrames(
    page,
    frames.map((frame) => frame - window.first),
  );
  const { item } = await drawWindow(job, window, `${id}-pictures`);
  await keepExportFrames(page, []);
  await mkdir(OUT_DIR, { recursive: true });
  for (const frame of frames) {
    const picture = await exportedPicture(page, item, frame - window.first);
    await writeFile(
      path.join(OUT_DIR, `${id}-${window.why.replace(/\W+/g, '_')}-f${frame}.png`),
      picture,
    );
  }
}

/**
 * The play screen of the case at the moments it names: recorded in the baseline, or compared with
 * it. The pictures are kept (for looking at when they differ).
 */
async function playScreen(c: FrameCase, baseline: CaseBaseline): Promise<void> {
  const pictures = await screenPictures(page, c.screen!);
  await mkdir(OUT_DIR, { recursive: true });
  for (const { shot, png } of pictures) {
    await writeFile(
      path.join(OUT_DIR, `${c.id}-screen-${MODE}-${shot.why.replace(/\W+/g, '_')}.png`),
      png,
    );
  }
  const shots = pictures.map((picture) => picture.shot);
  // A picture of one colour (a screen that drew nothing) would make every comparison pass.
  expect(
    new Set(shots.map((shot) => shot.hash)).size,
    `${c.id}: different pictures`,
  ).toBeGreaterThan(1);
  if (MODE === 'record') await writeBaselineScreen(c.id, shots);
  else expect(screenProblems(baseline.screen, shots), `${c.id}: play screen`).toEqual([]);
}

/** One case: its studio, its job, the plan, then the windows. */
async function runCase(c: FrameCase): Promise<void> {
  const started = performance.now();
  // Refused before anything is drawn.
  if (MODE === 'record') assertCanRecord(c.id, OVERWRITE);
  uncutTimeline = null;
  await prepareStudio(c);
  const job = caseJob(await jobOfStudio(c.id), c);
  const plan = await planOf(job);
  const done =
    MODE === 'record'
      ? await record(c, job, plan)
      : await compare(job, plan, await readBaseline(c.id));
  if (MODE === 'compare' && c.cut && uncutTimeline !== null) {
    await checkCutResultsCard(c, job, uncutTimeline);
  }
  if (c.screen) await playScreen(c, done.baseline);
  if (c.thumbnail) {
    const hash = await exportedThumbnailHash(launched, path.join(OUT_DIR, `${c.id}-${MODE}`));
    if (MODE === 'record') await writeBaselineThumbnail(c.id, hash);
    else expect(hash, `${c.id}: the hash of the exported thumbnail`).toBe(done.baseline.thumbnail);
  }
  const hashed = done.baseline.windows.reduce((sum, w) => sum + w.hashes.length, 0);
  expect(hashed, `${c.id}: frames hashed`).toBeGreaterThan(0);
  const seconds = (performance.now() - started) / 1000;
  reports.push({
    id: c.id,
    frames: frameCountOf(plan.durationMs, c.video.fps),
    hashedFrames: hashed,
    seconds,
    differing: done.differing,
    outside: done.outside,
    spans: done.spans,
    mixPlan: done.mixPlan,
  });
  console.info(
    `${c.id}: ${MODE}: ${hashed} frames hashed of ${reports.at(-1)!.frames}, ${seconds.toFixed(0)} s, mix plan ${done.mixPlan}`,
  );
}

/** The summary of the run, written beside the pictures. */
async function writeSummary(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(
    path.join(OUT_DIR, `summary-${MODE}.json`),
    `${JSON.stringify({ mode: MODE, renderer, reports }, null, 1)}\n`,
  );
}

/**
 * One test for each case, each in an app of its own: what the app remembers between projects (the
 * layout preset new projects start from, the library) would make a case depend on those before it.
 */
function suite(): void {
  afterAll(writeSummary);
  for (const c of selectedCases()) {
    it(
      `${MODE === 'record' ? 'records' : 'compares'} ${c.id}`,
      async () => {
        launched = await launchApp();
        try {
          page = launched.page;
          await hashDrawnFrames(page);
          render = watchRenderWindow(launched);
          videos = path.join(launched.tempDir, 'out');
          if (c.madeUpOnline) await fakeOnlineAnswers(launched, { boards: FRAME_BOARDS });
          await runCase(c);
          expect(render.errors).toEqual([]);
        } finally {
          await launched.close();
        }
      },
      CASE_TIMEOUT,
    );
  }
}

if (MODE === undefined) {
  describe.skip('Frame hashes of default projects (ORD_FRAME_BASELINE=record|compare)', () => {
    it('is skipped', () => {});
  });
} else if (MODE !== 'record' && MODE !== 'compare') {
  throw new Error(`ORD_FRAME_BASELINE is "${MODE}", not record or compare`);
} else {
  describeWithLocalData(
    'Frame hashes of default projects (local data)',
    [LOCAL_FILES.frameBaselineCases, LOCAL_FILES.stableInstall],
    () => {
      suite();
    },
  );
}
