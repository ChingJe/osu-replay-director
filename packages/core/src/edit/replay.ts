/**
 * Where a clip reads the replay: the beatmap time it shows at a video time, and the **session** it
 * reads. A session is one simulation of the play; every clip that reads the replay with the same
 * **origin** (the beatmap time the replay would be at video time 0) reads the same one, so a
 * playfield and the HUD over it cost one simulation, while a HUD clip moved alone, away from its
 * playfield partner, is a second.
 */

import type { EditTimeline, ElementClip, PlayfieldClip, SceneClip } from './edit-timeline.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';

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

/** The session key of the clips with origin `origin`. */
export function replaySession(origin: number): string {
  return `replay:${origin}`;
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

/**
 * The beatmap time of the replay at video time `t` on the lowest track that has an enabled
 * playfield clip there; null when no playfield is. What a replay element starts at when it is
 * put where the playfield is (a new clip, or switched back from the result).
 */
export function playfieldTimeAt(timeline: Readonly<EditTimeline>, t: number): number | null {
  const rate = timeline.clockRate;
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'playfield' || clip.disabled) continue;
      if (t >= clip.start && t < clipEnd(clip, rate)) {
        return clip.inPoint + (t - clip.start) * rate;
      }
    }
  }
  return null;
}

/**
 * The beatmap time the play is at, at video time `t`: where a playfield shows it, else where the
 * last one that ended before `t` stopped; null when none has started. What a results card is in
 * step with, and what tells whether the play is over there.
 */
export function playMomentAt(timeline: Readonly<EditTimeline>, t: number): number | null {
  const under = playfieldTimeAt(timeline, t);
  if (under !== null) return under;
  const rate = timeline.clockRate;
  let last: { end: number; outPoint: number } | null = null;
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'playfield' || clip.disabled) continue;
      const end = clipEnd(clip, rate);
      if (end <= t + TIME_EPSILON && (last === null || end > last.end)) {
        last = { end, outPoint: clip.outPoint };
      }
    }
  }
  return last === null ? null : last.outPoint;
}
