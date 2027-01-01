/**
 * Where a clip reads the replay: the beatmap time it shows at a video time, and the **session** it
 * reads. A session is one simulation of a play; every clip that reads the same replay with the same
 * **origin** (the beatmap time the replay would be at video time 0) reads the same one, so a
 * playfield and the HUD over it cost one simulation, while a HUD clip moved alone, away from its
 * playfield partner, is a second.
 */

import type { EditTimeline, ElementClip, PlayfieldClip, SceneClip } from './edit-timeline.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import { extentOf, factsOf, playOf, playsRead, rangeRead } from './plays.ts';
import type { PlayClip, PlayExtents, PlayNumber, PlaysFacts } from './plays.ts';

/** A clip that reads the replay. */
export type ReplayClip =
  PlayfieldClip | ((ElementClip | SceneClip) & { replay: { inPoint: number } });

/** The beatmap time range clips may read: the replay between its start and its end (or fail). */
export interface ReplayRange {
  start: number;
  end: number;
}

/**
 * The origin of a clip that shows the replay from `inPoint` at video time `start` and goes on at
 * `clockRate`, rounded to a microsecond so that clips cut from the same source agree.
 */
function replayOrigin(inPoint: number, start: number, clockRate: number): number {
  return Math.round((inPoint - start * clockRate) * 1000) / 1000;
}

/** The beatmap time a clip reading from `inPoint` shows at video time `t`, held at the ends of `range`. */
export function replayTime(
  inPoint: number,
  start: number,
  t: number,
  clockRate: number,
  range: Readonly<ReplayRange>,
): number {
  return Math.min(range.end, Math.max(range.start, inPoint + (t - start) * clockRate));
}

/** From which beatmap time `play` shows the final result: the last judgement, the end at latest. */
export function finalFromOf(facts: PlaysFacts, extents: PlayExtents, play: PlayNumber): number {
  const { end } = extentOf(extents, play);
  return Math.min(factsOf(facts, play).decidedAt ?? end, end);
}

/** From which beatmap time every play `clip` shows is final (see `finalFromOf`). */
export function finalFromOfClip(
  facts: PlaysFacts,
  extents: PlayExtents,
  clip: Readonly<PlayClip>,
): number {
  return Math.max(...playsRead(clip).map((play) => finalFromOf(facts, extents, play)));
}

/**
 * Whether `clip` needs a playback of the replay. A results card that starts reading where the
 * result is final already (`finalFrom`, beatmap ms) is drawn as the result, also before its start
 * in a transition, and needs none.
 */
export function needsPlayback(
  clip: Readonly<{ kind: string }>,
  finalFrom: number,
): clip is ReplayClip {
  if (!readsReplay(clip)) return false;
  return clip.kind !== 'scene' || replayInPoint(clip) < finalFrom - TIME_EPSILON;
}

/** The replay in-point of `clip`: a playfield's, or what an element or a results card reads from. */
export function replayInPoint(clip: Readonly<ReplayClip>): number {
  return clip.kind === 'playfield' ? clip.inPoint : clip.replay.inPoint;
}

/** Whether `clip` reads the replay. */
export function readsReplay(clip: Readonly<{ kind: string }>): clip is ReplayClip {
  if (clip.kind === 'playfield') return true;
  if (clip.kind === 'scene') return (clip as SceneClip).replay !== undefined;
  return clip.kind === 'element' && (clip as ElementClip).replay !== null;
}

/** The origin of a clip that reads the replay. */
export function replayClipOrigin(clip: Readonly<ReplayClip>, clockRate: number): number {
  return replayOrigin(replayInPoint(clip), clip.start, clockRate);
}

/** The session key of the clips that read the same play (`play`: the clip's) with the same origin. */
export function replaySession(
  clip: Readonly<ReplayClip>,
  clockRate: number,
  play: PlayNumber = playOf(clip),
): string {
  const origin = replayClipOrigin(clip, clockRate);
  return play === 1 ? `replay:${origin}` : `replay:${play}:${origin}`;
}

/**
 * The beatmap time of `play` at video time `t` on the lowest track that has an enabled
 * playfield clip of it there; null when none is. What a replay element starts at when it is
 * put where the playfield is (a new clip, or switched back from the result).
 */
export function playfieldTimeAt(
  timeline: Readonly<EditTimeline>,
  t: number,
  play: PlayNumber,
): number | null {
  const rate = timeline.clockRate;
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'playfield' || clip.disabled || playOf(clip) !== play) continue;
      if (t >= clip.start && t < clipEnd(clip, rate)) {
        return clip.inPoint + (t - clip.start) * rate;
      }
    }
  }
  return null;
}

/**
 * The beatmap time an element of `play` is in step with at video time `t`: that of its play, or of
 * the other where only that one is, as plays side by side share the clock of the beatmap.
 */
export function sharedTimeAt(
  timeline: Readonly<EditTimeline>,
  t: number,
  play: PlayNumber,
): number | null {
  const own = playfieldTimeAt(timeline, t, play);
  if (own !== null || timeline.others === undefined) return own;
  return playfieldTimeAt(timeline, t, play === 1 ? 2 : 1);
}

/**
 * The beatmap time `play` is at, at video time `t`: where a playfield shows it, else where the
 * last one that ended before `t` stopped; null when none has started. What a results card is in
 * step with, and what tells whether the play is over there.
 */
export function playMomentAt(
  timeline: Readonly<EditTimeline>,
  t: number,
  play: PlayNumber,
): number | null {
  const under = playfieldTimeAt(timeline, t, play);
  if (under !== null) return under;
  const rate = timeline.clockRate;
  let last: { end: number; outPoint: number } | null = null;
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'playfield' || clip.disabled || playOf(clip) !== play) continue;
      const end = clipEnd(clip, rate);
      if (end <= t + TIME_EPSILON && (last === null || end > last.end)) {
        last = { end, outPoint: clip.outPoint };
      }
    }
  }
  return last === null ? null : last.outPoint;
}

/** The beatmap time under `clip`, as `playfieldTimeAt`: under what shows both plays, of the first that is there. */
export function timeUnder(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<ElementClip | SceneClip>,
): number | null {
  for (const play of playsRead(clip)) {
    const under = playfieldTimeAt(timeline, clip.start, play);
    if (under !== null) return under;
  }
  return null;
}

/**
 * The beatmap time what `clip` shows is at, at video time `t`; null when none of it has started. One
 * of both plays goes on with the play that is still there, and past both from where the later one
 * stopped.
 */
export function momentOfClip(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<PlayClip>,
  t: number,
): number | null {
  const plays = playsRead(clip);
  for (const play of plays) {
    const under = playfieldTimeAt(timeline, t, play);
    if (under !== null) return under;
  }
  const moments = plays.flatMap((play) => playMomentAt(timeline, t, play) ?? []);
  return moments.length === 0 ? null : Math.max(...moments);
}

/** The beatmap time `clip` would start at in step with what it shows (see `momentOfClip`). */
export function stepOfClip(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<PlayClip & { start: number }>,
): number {
  const { start } = rangeRead(timeline, clip);
  return Math.max(start, momentOfClip(timeline, clip, clip.start) ?? start);
}

/**
 * `replay` for every results card of `timeline` that shows the result, so that it reads the replay
 * in step with the play: what a card made new does.
 */
export function followPlayOnResults(timeline: EditTimeline): void {
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'scene' || clip.scene !== 'results' || clip.replay !== undefined) continue;
      clip.replay = { inPoint: stepOfClip(timeline, clip) };
    }
  }
}
