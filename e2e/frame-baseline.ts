// The files and the arithmetic of the frame baselines (`default-frames.e2e.ts`): the cases to
// export, the stretches of each video whose frames are hashed, and the comparison of two sets of
// hashes. The baselines live in the local data folder (`frame-baselines`), never in the repository.
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, FrameRate, PlayExtent } from '@ord/core';
import { clipEnd } from '../packages/core/src/edit/clips.ts';
import type { VideoClip } from '../packages/core/src/edit/edit-timeline.ts';
import { trackJoins } from '../packages/core/src/edit/transition.ts';
import { LOCAL_DIR } from '../test-support/local-data.ts';

/** The folder of the baselines and of the case list. */
export const BASELINE_DIR = path.join(LOCAL_DIR, 'frame-baselines');

/** How a stretch of video time is told apart in the reports: `[startMs, endMs)`. */
export interface Span {
  readonly startMs: number;
  readonly endMs: number;
  readonly why: string;
}

/** Which stretches of a video a case hashes: `full` is the whole set, `short` is for slow cases. */
export type WindowProfile = 'full' | 'short';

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
  /** The failure effect the time line has instead of the project's. */
  readonly failureStyle?: 'classic' | 'freeze';
  /**
   * Video time cut out of the project in the studio before exporting, as the user would:
   * the razor at both ends and a delete of what lies between.
   */
  readonly cut?: { readonly startMs: number; readonly endMs: number };
  readonly windows: WindowProfile;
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
}

/** The cases of `file`; read when the suite is declared, to make a test of each. */
export function readCases(file: string): FrameCases {
  const cases = JSON.parse(readFileSync(file, 'utf8')) as FrameCases;
  if (cases.version !== 1) throw new Error(`${file}: unknown version ${cases.version}`);
  return cases;
}

const baselineFile = (id: string): string => path.join(BASELINE_DIR, `${id}.json`);
export const mixPlanFile = (id: string): string => path.join(BASELINE_DIR, `${id}.mixplan.json`);

export async function writeBaseline(baseline: CaseBaseline, mixPlan: unknown): Promise<void> {
  await mkdir(BASELINE_DIR, { recursive: true });
  await writeFile(baselineFile(baseline.id), `${JSON.stringify(baseline)}\n`);
  await writeFile(mixPlanFile(baseline.id), `${JSON.stringify(mixPlan)}\n`);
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
  /** Where the first gameplay clip starts; null without one. */
  readonly playStartMs: number | null;
  /** Where the failure effect starts and ends; null for a play that does not fail. */
  readonly failure: { readonly startMs: number; readonly endMs: number } | null;
  /** Where the results card starts; null without one. */
  readonly resultsStartMs: number | null;
}

/** The landmarks of `job`'s video (the project as the page makes it, before any change). */
export function landmarksOf(job: ExportJob, durationMs: number): VideoLandmarks {
  const { timeline } = job;
  const clips: VideoClip[] = timeline.video.flatMap((track) => track.clips);
  const starts = (kind: VideoClip['kind']): VideoClip[] =>
    clips.filter((clip) => clip.kind === kind && !clip.disabled);
  const first = (found: VideoClip[]): VideoClip | undefined =>
    found.sort((a, b) => a.start - b.start)[0];
  const play = first(starts('gameplay'));
  const fail = first(starts('fail'));
  const results = first(
    starts('scene').filter((clip) => clip.kind === 'scene' && clip.scene === 'results'),
  );
  return {
    durationMs,
    playStartMs: play?.start ?? null,
    failure: fail ? { startMs: fail.start, endMs: clipEnd(fail, timeline.clockRate) } : null,
    resultsStartMs: results?.start ?? null,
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
  const frames = Math.ceil((landmarks.durationMs * fps) / 1000 - 1e-9);
  const at = (ms: number): number => Math.min(frames, Math.max(0, Math.round((ms * fps) / 1000)));
  const play = landmarks.playStartMs ?? 0;
  const results = landmarks.resultsStartMs ?? landmarks.durationMs;
  const wanted: FrameWindow[] = [];
  if (profile === 'short') {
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

/** The range of video time of a window, as the export job takes it. */
export function windowRange(window: FrameWindow, fps: number): { start: number; end: number } {
  return { start: (window.first * 1000) / fps, end: (window.end * 1000) / fps };
}

// ---- What changes by design ----------------------------------------------------------------

/**
 * Where the project's picture changes by design in the steps that follow: the windows of its
 * joins (a card crossfading with the play, say) and the entrance and exit of its cards.
 */
export function volatileSpans(job: ExportJob): Span[] {
  const { timeline } = job;
  const spans: Span[] = [];
  for (const track of timeline.video) {
    for (const join of trackJoins(track, timeline.clockRate, 1000 / job.video.fps).values()) {
      if (join.kind !== 'cut') {
        spans.push({ startMs: join.start, endMs: join.end, why: `join ${join.kind}` });
      }
    }
    for (const clip of track.clips) {
      if (clip.kind !== 'scene' || clip.disabled) continue;
      const { inMs, outMs } = job.look.scenes[clip.scene].template;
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
    const ms = (frame * 1000) / fps;
    if (!allowed.some((span) => ms >= span.startMs - 1e-6 && ms < span.endMs)) outside.push(frame);
  }
  return { why: baseline.why, frames, outside };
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
