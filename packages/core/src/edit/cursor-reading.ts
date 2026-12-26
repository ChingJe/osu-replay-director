/** The cursor an element reads: the one the video shows of its play, slowed with it in a failure effect. */

import type { PackCursor } from '../style-packs/run/scope.ts';
import { cursorAt } from './cursor-path.ts';
import type { CursorPath } from './cursor-path.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { slowedTime } from './fail-clock.ts';
import { playEnd } from './play-facts.ts';
import type { PlayExtent, PlayFacts } from './play-facts.ts';
import { extentOf, playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import { readsReplay, replayInPoint, replayTime } from './replay.ts';
import type { ReplayClip, ReplayRange } from './replay.ts';

/** Video ms between two places that `cursorSmooth` averages. */
const CURSOR_SMOOTH_STEP_MS = 4;

interface FailWindow {
  readonly start: number;
  readonly duration: number;
}

interface CursorClock {
  readonly inPoint: number;
  readonly start: number;
  readonly rate: number;
  readonly range: Readonly<ReplayRange>;
  /** Beatmap ms. */
  readonly failAt: number;
  readonly fails: readonly FailWindow[];
}

const failsOfTimeline = new WeakMap<object, Map<PlayNumber, readonly FailWindow[]>>();

function failsOf(timeline: Readonly<EditTimeline>, play: PlayNumber): readonly FailWindow[] {
  let byPlay = failsOfTimeline.get(timeline);
  if (byPlay === undefined) {
    byPlay = new Map();
    failsOfTimeline.set(timeline, byPlay);
  }
  const known = byPlay.get(play);
  if (known !== undefined) return known;
  const fails: FailWindow[] = [];
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind === 'fail' && !clip.disabled && playOf(clip) === play) {
        fails.push({ start: clip.start, duration: clip.duration });
      }
    }
  }
  fails.sort((a, b) => a.start - b.start);
  byPlay.set(play, fails);
  return fails;
}

function cursorClockOf(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<ReplayClip>,
  play: Readonly<PlayExtent>,
): CursorClock {
  const number = playOf(clip);
  return {
    inPoint: replayInPoint(clip),
    start: clip.start,
    rate: timeline.clockRate,
    range: extentOf(timeline, number),
    failAt: play.failTime ?? playEnd(play),
    fails: failsOf(timeline, number),
  };
}

/** Beatmap ms at video ms `video`. */
function cursorTimeAt(clock: CursorClock, video: number): number {
  const own = replayTime(clock.inPoint, clock.start, video, clock.rate, clock.range);
  // A time worked out from a clip's length can fall a rounding error short of the fail.
  if (own < clock.failAt - 1e-3) return own;
  let fail: FailWindow | undefined;
  for (const window of clock.fails) {
    if (window.start > video) break;
    fail = window;
  }
  if (fail === undefined) return own;
  const progress = (video - fail.start) / fail.duration;
  return slowedTime(clock.failAt, progress, fail.duration, clock.rate);
}

/** Null without a path or a recorded place. `smooth` weighs a place less the older it is. */
function cursorReading(
  path: CursorPath | undefined,
  clock: CursorClock,
  video: number,
): PackCursor | null {
  if (path === undefined) return null;
  const now = cursorAt(path, cursorTimeAt(clock, video));
  if (now === null) return null;
  const averages = new Map<number, { x: number; y: number }>();
  const average = (ms: number): { x: number; y: number } => {
    const known = averages.get(ms);
    if (known !== undefined) return known;
    const steps = Math.max(1, Math.ceil(ms / CURSOR_SMOOTH_STEP_MS));
    let x = 0;
    let y = 0;
    let weights = 0;
    for (let i = 0; i < steps; i += 1) {
      const age = (i * ms) / steps;
      const weight = 1 - age / ms;
      const place = i === 0 ? now : cursorAt(path, cursorTimeAt(clock, video - age))!;
      x += place.x * weight;
      y += place.y * weight;
      weights += weight;
    }
    const found = { x: x / weights, y: y / weights };
    averages.set(ms, found);
    return found;
  };
  return {
    x: now.x,
    y: now.y,
    smooth: (axis, ms) => average(ms)[axis],
  };
}

const replayClipsOfTimeline = new WeakMap<object, Map<string, Readonly<ReplayClip>>>();

function replayClipOf(
  timeline: Readonly<EditTimeline>,
  clipId: string,
): Readonly<ReplayClip> | undefined {
  let clips = replayClipsOfTimeline.get(timeline);
  if (clips === undefined) {
    clips = new Map();
    for (const track of timeline.video) {
      for (const clip of track.clips) if (readsReplay(clip)) clips.set(clip.id, clip);
    }
    replayClipsOfTimeline.set(timeline, clips);
  }
  return clips.get(clipId);
}

/** Null for a clip that reads no replay, or of a play `facts` has nothing of. */
export function clipCursorAt(
  timeline: Readonly<EditTimeline>,
  facts: { of(play: PlayNumber): Readonly<PlayFacts> | undefined },
  clipId: string,
  video: number,
): PackCursor | null {
  const clip = replayClipOf(timeline, clipId);
  if (clip === undefined) return null;
  const known = facts.of(playOf(clip));
  if (known === undefined) return null;
  return cursorReading(known.cursor, cursorClockOf(timeline, clip, known.play), video);
}

const STILL_CLOCK: CursorClock = {
  inPoint: 0,
  start: 0,
  rate: 1,
  range: { start: Number.NEGATIVE_INFINITY, end: Number.POSITIVE_INFINITY },
  failAt: Number.POSITIVE_INFINITY,
  fails: [],
};

/** The cursor of `path` at `time` of a play at its normal speed with no failure effect, as a preview draws it. */
export function pathCursorAt(path: CursorPath, time: number): PackCursor | null {
  return cursorReading(path, STILL_CLOCK, time);
}
