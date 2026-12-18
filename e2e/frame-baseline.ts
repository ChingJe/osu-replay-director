// The files and the arithmetic of the frame baselines (`default-frames.e2e.ts`): the cases to
// export, the stretches of each video whose frames are hashed, and the comparison of two sets of
// hashes. The baselines live in the local data folder (`frame-baselines`), never in the repository.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sceneStyleTiming } from '@ord/core';
import type { ExportJob, FrameRate, PlayExtent } from '@ord/core';
import { clipEnd } from '../packages/core/src/edit/clips.ts';
import type { VideoClip } from '../packages/core/src/edit/edit-timeline.ts';
import {
  DEFAULT_PLAYBACK_PREFS,
  parsePlaybackPrefs,
} from '../packages/web/src/prefs/export-prefs.ts';
import type { PlaybackPrefs } from '../packages/web/src/prefs/export-prefs.ts';
import { LOCAL_DIR } from '../test-support/local-data.ts';

/** The folder of the baselines and of the case list. */
const BASELINE_DIR = path.join(LOCAL_DIR, 'frame-baselines');

/** How a stretch of video time is told apart in the reports: `[startMs, endMs)`. */
export interface Span {
  readonly startMs: number;
  readonly endMs: number;
  readonly why: string;
}

/**
 * Which stretches of a video a case hashes: `full` is the usual set, `short` is for slow cases,
 * `whole` is every frame of the video in one stretch (frames drawn in order from the first, as
 * no ranged window does).
 */
export type WindowProfile = 'full' | 'short' | 'whole';

/**
 * What a case checks of the play screen (the studio's playback view, which draws the play itself
 * and not through the video's compositor): the screen is paused at fixed moments and its picture
 * hashed. Moments are ms of the play's own time, counted from the first playfield clip's start.
 */
export interface ScreenSpec {
  /** Cuts the play in two at this many ms into it (the clips linked to the play are cut with it). */
  readonly cutAtMs?: number;
  /** The skin the part after the cut (and everything that has a skin from there on) takes. */
  readonly secondSkin?: string;
  /** Moments to pause at, ms into the play. */
  readonly at: readonly number[];
}

/** The picture of the play screen at one moment: `why` names the moment, `hash` is the picture's. */
export interface ScreenShot {
  readonly why: string;
  readonly hash: string;
}

/**
 * How the pictures `drawn` differ from the `recorded` ones, one sentence for each moment that
 * differs, is missing or is new; empty when they are the same.
 */
export function screenProblems(
  recorded: readonly ScreenShot[] | undefined,
  drawn: readonly ScreenShot[],
): string[] {
  if (recorded === undefined) return ['the baseline has no play screen pictures'];
  const problems: string[] = [];
  const now = new Map(drawn.map((shot) => [shot.why, shot.hash]));
  for (const shot of recorded) {
    const hash = now.get(shot.why);
    if (hash === undefined) problems.push(`${shot.why}: not drawn`);
    else if (hash !== shot.hash) problems.push(`${shot.why}: the picture differs`);
  }
  for (const shot of drawn) {
    if (!recorded.some((r) => r.why === shot.why)) problems.push(`${shot.why}: not recorded`);
  }
  return problems;
}

/** One case: a play (or Auto) and how its default project is exported. */
export interface FrameCase {
  /** The name of the baseline files. */
  readonly id: string;
  readonly note?: string;
  /**
   * What is played: a replay (`replayFile` as in `pp/plays.manifest.json`: relative to the local
   * data folder, or `stable:` and a path in the stable folder; `osuPath` relative to the stable
   * Songs folder), or Auto on the synthetic map.
   */
  readonly play:
    | { readonly kind: 'replay'; readonly replayFile: string; readonly osuPath: string }
    | { readonly kind: 'auto' };
  readonly video: {
    readonly width: number;
    readonly height: number;
    readonly fps: FrameRate;
    readonly motionBlur?: { readonly frames: number; readonly shutter: number };
  };
  /** A built-in layout preset applied in the studio before exporting (`builtin:showcase`…). */
  readonly layoutPreset?: string;
  /** The song under the intro cards the project is made with (the setting's `Song preview`). */
  readonly introMusic?: 'preview';
  /** The accent colour of the export settings the app runs with, which the classic theme follows. */
  readonly exportAccent?: string;
  /** The failure effect the time line has instead of the project's. */
  readonly failureStyle?: 'classic' | 'freeze';
  /**
   * Video time cut out of the project in the studio before exporting, as the user would:
   * the razor at both ends and a delete of what lies between.
   */
  readonly cut?: { readonly startMs: number; readonly endMs: number };
  /**
   * A project file as the app stores it (`projects/<name>` in the baseline folder), put in place of
   * the project the play opens with before the case is drawn. A file written by an older version
   * is upgraded when the play opens with it, which is what such a case checks.
   */
  readonly projectFile?: string;
  /**
   * Skin files (relative to the local data folder), imported into the app's library before the
   * project file opens: the first replaces the skin the file names for the whole video, and the
   * second, if there is one, is given to everything from the second playfield clip on once the
   * file is open (the file's play must be cut in two). Needs `projectFile`.
   */
  readonly skins?: readonly string[];
  /** The play screen is paused at fixed moments and its pictures hashed (see `ScreenSpec`). */
  readonly screen?: ScreenSpec;
  /**
   * The theme every clip of the project must carry once the file is opened (the version that keeps
   * a theme on each clip upgrades a file of one that kept one theme for the project).
   */
  readonly expectTheme?: { readonly baseId: string; readonly accent: string };
  /** The online data is made up (a global board and boards by mods), as in the other tests. */
  readonly madeUpOnline?: boolean;
  /** The picture the thumbnail workspace exports is hashed too. */
  readonly thumbnail?: boolean;
  readonly windows: WindowProfile;
}

/**
 * What is wrong with the clips a project opened with, or null: `opened` must be exactly the clips
 * of the file, `given` (each as `id:kind`, in any order).
 */
export function openedClipsProblem(
  given: readonly string[],
  opened: readonly string[],
): string | null {
  const wanted = [...given].sort();
  const got = [...opened].sort();
  if (JSON.stringify(wanted) === JSON.stringify(got)) return null;
  const missing = wanted.filter((id) => !got.includes(id));
  const extra = got.filter((id) => !wanted.includes(id));
  return `its clips are not there (missing: ${missing.join(', ') || 'none'}; unexpected: ${extra.join(', ') || 'none'})`;
}

export interface FrameCases {
  readonly version: 1;
  readonly cases: readonly FrameCase[];
}

/** The hashes of one stretch of a case's video. */
export interface HashedWindow {
  /** Why this stretch is hashed (`head`, `fail`, `tail`, `sample 2`…). */
  readonly why: string;
  /** Frame numbers of the video, `[first, first + hashes.length)`. */
  readonly first: number;
  readonly hashes: readonly string[];
}

/** What a baseline holds of one case. */
export interface CaseBaseline {
  readonly format: 'osu-replay-director/frame-baseline';
  readonly version: 1;
  readonly id: string;
  /** The WebGL renderer that drew the pictures: hashes of another one are not comparable. */
  readonly renderer: string;
  readonly video: FrameCase['video'];
  readonly durationMs: number;
  readonly frameCount: number;
  readonly extent: PlayExtent;
  /**
   * Where the project as it was recorded changes by design in the next steps (the windows of its
   * joins, the entrance and exit of its cards); a comparison that allows them lists them.
   */
  readonly volatile: readonly Span[];
  readonly windows: readonly HashedWindow[];
  /** The hash of the exported thumbnail picture, for a case that asks for it. */
  readonly thumbnail?: string;
  /** The pictures of the play screen, for a case that asks for them. */
  readonly screen?: readonly ScreenShot[];
}

/** The cases of `file`; read when the suite is declared, to make a test of each. */
export function readCases(file: string): FrameCases {
  const cases = JSON.parse(readFileSync(file, 'utf8')) as FrameCases;
  if (cases.version !== 1) throw new Error(`${file}: unknown version ${cases.version}`);
  const ids = new Set<string>();
  for (const c of cases.cases) {
    // The id names the baseline files: two cases with one would overwrite each other.
    if (ids.has(c.id)) throw new Error(`${file}: the case id "${c.id}" is used twice`);
    ids.add(c.id);
    if (c.screen?.secondSkin !== undefined && c.screen.cutAtMs === undefined) {
      throw new Error(`${file}: the case "${c.id}" gives a second skin and no cut`);
    }
    if (c.screen !== undefined && c.screen.at.length === 0) {
      throw new Error(`${file}: the case "${c.id}" has a play screen and no moment to pause at`);
    }
  }
  return cases;
}

/** The folder of the project files the cases open (`FrameCase.projectFile`). */
export const projectFilePath = (name: string): string => path.join(BASELINE_DIR, 'projects', name);

const baselineFile = (id: string): string => path.join(BASELINE_DIR, `${id}.json`);
export const mixPlanFile = (id: string): string => path.join(BASELINE_DIR, `${id}.mixplan.json`);

/**
 * Whether recording `id` would replace a baseline. A comparison against a baseline that was
 * silently replaced by the code it should check passes by construction, so recording over one
 * takes `overwrite` (ORD_FRAME_OVERWRITE=1).
 */
export function assertCanRecord(id: string, overwrite: boolean): void {
  if (!overwrite && (existsSync(baselineFile(id)) || existsSync(mixPlanFile(id)))) {
    throw new Error(
      `The baseline of "${id}" exists in ${BASELINE_DIR}; recording replaces it. ` +
        'Set ORD_FRAME_OVERWRITE=1 to do that on purpose.',
    );
  }
}

export async function writeBaseline(baseline: CaseBaseline, mixPlan: unknown): Promise<void> {
  await mkdir(BASELINE_DIR, { recursive: true });
  await writeFile(baselineFile(baseline.id), `${JSON.stringify(baseline)}\n`);
  await writeFile(mixPlanFile(baseline.id), `${JSON.stringify(mixPlan)}\n`);
}

/** Adds the hash of the exported thumbnail to the baseline of `id`. */
export async function writeBaselineThumbnail(id: string, hash: string): Promise<void> {
  const baseline = await readBaseline(id);
  await writeFile(baselineFile(id), `${JSON.stringify({ ...baseline, thumbnail: hash })}\n`);
}

/** Adds the pictures of the play screen to the baseline of `id`. */
export async function writeBaselineScreen(
  id: string,
  screen: readonly ScreenShot[],
): Promise<void> {
  const baseline = await readBaseline(id);
  await writeFile(baselineFile(id), `${JSON.stringify({ ...baseline, screen })}\n`);
}

export async function readBaseline(id: string): Promise<CaseBaseline> {
  const baseline = JSON.parse(await readFile(baselineFile(id), 'utf8')) as CaseBaseline;
  if (baseline.format !== 'osu-replay-director/frame-baseline' || baseline.version !== 1) {
    throw new Error(`${baselineFile(id)} is not a frame baseline of this version`);
  }
  return baseline;
}

// ---- Which frames --------------------------------------------------------------------------

/** What of a project's video the stretches are placed by, video ms. */
export interface VideoLandmarks {
  readonly durationMs: number;
  /** Where the first playfield clip starts; null without one. */
  readonly playStartMs: number | null;
  /** Where the failure effect starts and ends; null for a play that does not fail. */
  readonly failure: { readonly startMs: number; readonly endMs: number } | null;
  /** Where the results card starts; null without one. */
  readonly resultsStartMs: number | null;
  /** The video time the case cuts at, when it cuts; null otherwise. */
  readonly cutMs: number | null;
}

/** The landmarks of `job`'s video (the project as the page makes it, before any change). */
export function landmarksOf(
  job: ExportJob,
  durationMs: number,
  cutMs: number | null,
): VideoLandmarks {
  const { timeline } = job;
  const clips: VideoClip[] = timeline.video.flatMap((track) => track.clips);
  const starts = (kind: VideoClip['kind']): VideoClip[] =>
    clips.filter((clip) => clip.kind === kind && !clip.disabled);
  const first = (found: VideoClip[]): VideoClip | undefined =>
    found.sort((a, b) => a.start - b.start)[0];
  const play = first(starts('playfield'));
  const fail = first(starts('fail'));
  const results = first(
    starts('scene').filter((clip) => clip.kind === 'scene' && clip.scene === 'results'),
  );
  return {
    durationMs,
    playStartMs: play?.start ?? null,
    failure: fail ? { startMs: fail.start, endMs: clipEnd(fail, timeline.clockRate) } : null,
    resultsStartMs: results?.start ?? null,
    cutMs,
  };
}

/** A stretch of frames `[first, end)` and why it is hashed. */
export interface FrameWindow {
  readonly why: string;
  readonly first: number;
  readonly end: number;
}

/** Cards and the failure effect are 5 s and 1.5 s by default: a few seconds of play around them. */
const HEAD_AFTER_PLAY_MS = 3000;
const TAIL_BEFORE_RESULTS_MS = 3000;
const FAIL_BEFORE_MS = 1000;
const FAIL_AFTER_MS = 3000;
/** The regular sample between those: this many stretches, each this long. */
const SAMPLES = 3;
const SAMPLE_MS = 2000;
/** Around a cut: this long on each side. */
const CUT_AROUND_MS = 1500;

/** The number of frames of a video `durationMs` long. */
export function frameCountOf(durationMs: number, fps: number): number {
  return Math.max(0, Math.ceil((durationMs * fps) / 1000 - 1e-9));
}

/** How far two lengths of one video may be apart, ms: float rounding only. */
const DURATION_TOLERANCE_MS = 1e-6;

/** Whether two video lengths are the same up to float rounding. */
export function sameDuration(a: number, b: number): boolean {
  return Math.abs(a - b) <= DURATION_TOLERANCE_MS;
}

/**
 * The frames a video may have lost against its baseline, by case: `<id>:<frames>` pairs separated
 * by commas (`ORD_FRAME_SHORTER`). A cut that is made on every track ends the video where the
 * picture does; a baseline made when only some tracks were cut keeps the video alive for a
 * stretch where nothing is drawn after the last picture.
 */
export function parseShorter(text: string | undefined): Map<string, number> {
  const lost = new Map<string, number>();
  for (const entry of (text ?? '').split(',').filter((part) => part.trim() !== '')) {
    const [id, frames] = entry.split(':').map((part) => part.trim());
    const count = Number(frames);
    if (id === undefined || id === '' || !Number.isInteger(count) || count <= 0) {
      throw new Error(`ORD_FRAME_SHORTER wants <case>:<frames> pairs, got "${entry}"`);
    }
    lost.set(id, count);
  }
  return lost;
}

/**
 * The playback settings stored in the app before each case's project is made (`ORD_FRAME_PLAYBACK`):
 * a JSON object of playback settings, each a value the app keeps (`true` or `false` for an on/off
 * setting, a number in its range for a numeric one); null when it is not set.
 */
export function parsePlayback(text: string | undefined): Partial<PlaybackPrefs> | null {
  if (text === undefined) return null;
  const names = Object.keys(DEFAULT_PLAYBACK_PREFS);
  const ofType = (type: string): string[] =>
    names.filter((name) => typeof DEFAULT_PLAYBACK_PREFS[name as keyof PlaybackPrefs] === type);
  const wanted = `ORD_FRAME_PLAYBACK wants a JSON object of playback settings, true or false for ${ofType('boolean').join(', ')} and a number in the range the app keeps for ${ofType('number').join(', ')}, such as {"beatmapVideo":false,"backgroundDim":50}`;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${wanted}; got "${text}", which is not JSON`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${wanted}; got ${text}`);
  }
  for (const [name, value] of Object.entries(parsed)) {
    if (!names.includes(name)) throw new Error(`${wanted}; "${name}" is not one of them`);
    // The app replaces a value it does not keep with the default, so such a run would change nothing.
    if (parsePlaybackPrefs({ [name]: value })[name as keyof PlaybackPrefs] !== value) {
      throw new Error(`${wanted}; "${name}" is ${JSON.stringify(value)}`);
    }
  }
  return parsed as Partial<PlaybackPrefs>;
}

/**
 * Whether the last `lost` frames of `hashes` are one picture repeated: what a video shows while
 * nothing is drawn. A baseline whose lost frames were more than that would be hiding a change.
 */
export function isIdleTail(hashes: readonly string[], lost: number): boolean {
  if (lost <= 0 || lost >= hashes.length) return false;
  const tail = hashes.slice(hashes.length - lost);
  return tail.every((hash) => hash === tail[0]);
}

/** The recorded windows cut to the first `frames` frames of the video: a window past them goes. */
export function windowsWithin(windows: readonly HashedWindow[], frames: number): HashedWindow[] {
  return windows
    .filter((window) => window.first < frames)
    .map((window) => ({ ...window, hashes: window.hashes.slice(0, frames - window.first) }));
}

/**
 * The stretches of frames to hash, in order and not overlapping: the head (from the start to a
 * few seconds into the play), around the failure, the tail (from a few seconds before the results
 * to the end), and a regular sample of the play between. The `short` profile has only the
 * seconds around the play's start, the failure and the results, for the slow cases.
 */
export function frameWindows(
  landmarks: VideoLandmarks,
  fps: number,
  profile: WindowProfile,
): FrameWindow[] {
  const frames = frameCountOf(landmarks.durationMs, fps);
  const at = (ms: number): number => Math.min(frames, Math.max(0, Math.round((ms * fps) / 1000)));
  const play = landmarks.playStartMs ?? 0;
  const results = landmarks.resultsStartMs ?? landmarks.durationMs;
  const wanted: FrameWindow[] = [];
  if (profile === 'whole') {
    wanted.push({ why: 'whole', first: 0, end: frames });
  } else if (profile === 'short') {
    wanted.push({ why: 'head', first: at(play - 1000), end: at(play + 2000) });
    if (landmarks.failure) {
      wanted.push({
        why: 'fail',
        first: at(landmarks.failure.startMs - 500),
        end: at(landmarks.failure.endMs + 500),
      });
    }
    wanted.push({ why: 'tail', first: at(results - 1000), end: at(results + 2000) });
  } else {
    wanted.push({ why: 'head', first: 0, end: at(play + HEAD_AFTER_PLAY_MS) });
    if (landmarks.failure) {
      wanted.push({
        why: 'fail',
        first: at(landmarks.failure.startMs - FAIL_BEFORE_MS),
        end: at(landmarks.failure.endMs + FAIL_AFTER_MS),
      });
    }
    wanted.push({ why: 'tail', first: at(results - TAIL_BEFORE_RESULTS_MS), end: frames });
    if (landmarks.cutMs !== null) {
      wanted.push({
        why: 'cut',
        first: at(landmarks.cutMs - CUT_AROUND_MS),
        end: at(landmarks.cutMs + CUT_AROUND_MS),
      });
    }
    const from = play + HEAD_AFTER_PLAY_MS;
    const to = (landmarks.failure?.startMs ?? results) - TAIL_BEFORE_RESULTS_MS;
    for (let i = 1; i <= SAMPLES && to > from; i++) {
      const centre = from + ((to - from) * i) / (SAMPLES + 1);
      wanted.push({
        why: `sample ${i}`,
        first: at(centre - SAMPLE_MS / 2),
        end: at(centre + SAMPLE_MS / 2),
      });
    }
  }
  return mergeWindows(wanted);
}

/** The windows sorted, the empty ones dropped, and those that overlap or touch made one. */
function mergeWindows(windows: readonly FrameWindow[]): FrameWindow[] {
  const merged: { why: string; first: number; end: number }[] = [];
  for (const window of [...windows]
    .filter((w) => w.end > w.first)
    .sort((a, b) => a.first - b.first)) {
    const last = merged.at(-1);
    if (last && window.first <= last.end) {
      last.end = Math.max(last.end, window.end);
      last.why = `${last.why}+${window.why}`;
    } else merged.push({ ...window });
  }
  return merged;
}

/** Whether frame `frame` is in one of `windows`. */
export function windowsContain(windows: readonly FrameWindow[], frame: number): boolean {
  return windows.some((w) => frame >= w.first && frame < w.end);
}

/** The range of video time of a window, as the export job takes it. */
export function windowRange(window: FrameWindow, fps: number): { start: number; end: number } {
  return { start: (window.first * 1000) / fps, end: (window.end * 1000) / fps };
}

// ---- What changes by design ----------------------------------------------------------------

/**
 * Where the project's picture changes by design in the steps that follow: the entrance and exit
 * of its cards. (The recording of the baselines also kept the windows of the joins the project
 * had then; the time line has no joins now, and a recording is only made once.)
 */
export function volatileSpans(job: ExportJob): Span[] {
  const { timeline } = job;
  const spans: Span[] = [];
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'scene' || clip.disabled) continue;
      const { in: inMs, out: outMs } = sceneStyleTiming(clip.styleId, job.look.stylePacks)!;
      const end = clipEnd(clip, timeline.clockRate);
      if (clip.inPoint < inMs) {
        spans.push({
          startMs: clip.start,
          endMs: clip.start + inMs - clip.inPoint,
          why: `${clip.scene} entrance`,
        });
      }
      spans.push({ startMs: end - outMs, endMs: end, why: `${clip.scene} exit` });
    }
  }
  return spans;
}

// ---- Comparison ----------------------------------------------------------------------------

export interface WindowDifference {
  readonly why: string;
  /** Frame numbers of the video whose hash differs. */
  readonly frames: readonly number[];
  /** Of those, the frames in none of the allowed spans. */
  readonly outside: readonly number[];
}

/** The frames of `recorded` that differ from `baseline`'s, and those not in an allowed span. */
export function compareWindow(
  baseline: HashedWindow,
  recorded: readonly string[],
  fps: number,
  allowed: readonly Span[],
): WindowDifference {
  if (recorded.length !== baseline.hashes.length) {
    throw new Error(
      `${baseline.why}: ${recorded.length} frames drawn, ${baseline.hashes.length} recorded`,
    );
  }
  const frames: number[] = [];
  const outside: number[] = [];
  for (const [i, hash] of baseline.hashes.entries()) {
    if (recorded[i] === hash) continue;
    const frame = baseline.first + i;
    frames.push(frame);
    if (!inSpans(frame, fps, allowed)) outside.push(frame);
  }
  return { why: baseline.why, frames, outside };
}

/** Whether the start time of `frame` is in one of `spans` (`[start, end)`, to float rounding). */
function inSpans(frame: number, fps: number, spans: readonly Span[]): boolean {
  const ms = (frame * 1000) / fps;
  return spans.some((span) => ms >= span.startMs - 1e-6 && ms < span.endMs);
}

/** How many differing frames lie in an allowed span (a frame in two overlapping spans counts in both). */
export interface SpanCount {
  readonly why: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly differing: number;
}

/** For each of `spans`, how many of the differing frames of `differences` lie in it. */
export function countBySpan(
  differences: readonly WindowDifference[],
  fps: number,
  spans: readonly Span[],
): SpanCount[] {
  return spans.map((span) => ({
    why: span.why,
    startMs: span.startMs,
    endMs: span.endMs,
    differing: differences.reduce(
      (sum, d) => sum + d.frames.filter((frame) => inSpans(frame, fps, [span])).length,
      0,
    ),
  }));
}

/**
 * The frames to keep a picture of: the first differing frame of each allowed span that has any
 * (to see what the join or the card does there), and the first few outside every span (those fail
 * the comparison); `max` at most.
 */
export function pictureFrames(
  frames: readonly number[],
  fps: number,
  allowed: readonly Span[],
  max: number,
): number[] {
  const kept = new Set<number>();
  const seen = new Set<number>();
  let outside = 0;
  for (const frame of frames) {
    const ms = (frame * 1000) / fps;
    const span = allowed.findIndex((s) => ms >= s.startMs - 1e-6 && ms < s.endMs);
    if (span < 0) {
      if (outside++ < 3) kept.add(frame);
    } else if (!seen.has(span)) {
      seen.add(span);
      kept.add(frame);
    }
  }
  return [...kept].sort((a, b) => a - b).slice(0, max);
}

/** The spans a batch lets differ beyond the baseline's: `{ "<case id or *>": [{ startMs, endMs, why }] }`. */
export function parseExtraSpans(text: string, id: string): Span[] {
  const parsed = JSON.parse(text) as Record<string, unknown>;
  const spans: Span[] = [];
  for (const key of ['*', id]) {
    const list = parsed[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw new Error(`The spans of "${key}" are not a list`);
    for (const span of list as Partial<Span>[]) {
      if (
        typeof span.startMs !== 'number' ||
        typeof span.endMs !== 'number' ||
        !(span.endMs > span.startMs) ||
        typeof span.why !== 'string'
      ) {
        throw new Error(
          `A span of "${key}" needs startMs < endMs and a why: ${JSON.stringify(span)}`,
        );
      }
      spans.push({ startMs: span.startMs, endMs: span.endMs, why: span.why });
    }
  }
  return spans;
}

/** The parts of a mix plan that must not change: what sounds (the hit sounds, the game's sounds, the media) and how long. */
const HARD_PLAN_KEYS = ['sounds', 'media'] as const;

/**
 * How a mix plan compares with the recorded one: `hard` is the first difference in the sound
 * cues and the media cues, or in the length of the mix (those stay the same through the steps;
 * the length must be exactly `shorterBy` ms shorter when that is given: the video lost its idle
 * tail, see `parseShorter`);
 * `soft` is the first difference anywhere else (the song's cues and fades, the master), which some
 * steps change by design and which is only reported. The new plan goes through JSON first, as the
 * recorded one did (so `-0` and `NaN` are not told apart from what a file keeps).
 */
export function compareMixPlans(
  recorded: unknown,
  plan: unknown,
  shorterBy: number | null = null,
): { hard: string | null; soft: string | null } {
  const now = JSON.parse(JSON.stringify(plan)) as Record<string, unknown>;
  const before = recorded as Record<string, unknown>;
  let hard: string | null = null;
  const lengths = [before.durationMs, now.durationMs];
  if (
    typeof lengths[0] !== 'number' ||
    typeof lengths[1] !== 'number' ||
    !sameDuration(lengths[0] - (shorterBy ?? 0), lengths[1])
  ) {
    hard = '$.durationMs';
  }
  for (const key of HARD_PLAN_KEYS) {
    hard ??= firstDifference(before[key], now[key], `$.${key}`);
  }
  const rest = (plan: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(plan).filter(
        ([key]) => key !== 'durationMs' && !(HARD_PLAN_KEYS as readonly string[]).includes(key),
      ),
    );
  return { hard, soft: firstDifference(rest(before), rest(now)) };
}

/** The first place where two JSON values differ (a path), or null when they are the same. */
export function firstDifference(a: unknown, b: unknown, at = '$'): string | null {
  if (Object.is(a, b)) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return at;
  if (Array.isArray(a) !== Array.isArray(b)) return at;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const found = firstDifference(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key],
      `${at}.${key}`,
    );
    if (found !== null) return found;
  }
  return null;
}
