/**
 * When an element can be seen. Some elements are on screen only at certain moments of the play
 * (the skip button, the countdown): their types declare the beatmap time it is (`Appearances` in
 * the play facts, made by `playAppearances`), and from that a new time line puts their clips only
 * there (`elementClips`) and the timeline view shows the rest of a longer clip as unseen
 * (`unseenSpans`).
 */

import type { ProcessedBeatmap } from '../objects/types.ts';
import type { ElementType } from '../styles/element-types.ts';
import { countdownSections } from '../game/countdown-sections.ts';
import { skipTargetTime } from '../game/game.ts';
import { clipEnd } from './clips.ts';
import type { EditTimeline, ElementClip, PlayfieldClip } from './edit-timeline.ts';
import type { Appearances, BeatmapSpan } from './play-facts.ts';

/**
 * The element types that are seen only at times (`playAppearances` gives their times): a layout
 * preset saves their clips as one over the whole play and lays them over the times of the play it
 * is put on.
 */
export const SEEN_AT_TIMES: readonly ElementType[] = ['skip', 'countdown'];

/**
 * When the elements that are not always on screen can be seen in an attempt of `beatmap` that
 * starts at `introStart` (beatmap ms) at `rate`: the skip button from the start until the intro's
 * skip target (never when the intro is too short to skip), the countdown through the intro and the
 * breaks that are long enough.
 */
export function playAppearances(
  beatmap: ProcessedBeatmap,
  introStart: number,
  rate: number,
): Appearances {
  const target = skipTargetTime(beatmap);
  return {
    skip: target !== null && target > introStart ? [{ start: introStart, end: target }] : [],
    countdown: countdownSections(beatmap, introStart, rate).map(({ start, end }) => ({
      start,
      end,
    })),
  };
}

/** The video times at which playfield clip `clip` plays the beatmap times `spans`, in order. */
export function playfieldVideoSpans(
  clip: Readonly<PlayfieldClip>,
  rate: number,
  spans: readonly BeatmapSpan[],
): BeatmapSpan[] {
  return replayVideoSpans(clip.start, clip.inPoint, clip.outPoint, rate, spans);
}

/** The video times from `start` at which a clip reading the replay over `[from, to)` is at the beatmap times `spans`. */
export function replayVideoSpans(
  start: number,
  from: number,
  to: number,
  rate: number,
  spans: readonly BeatmapSpan[],
): BeatmapSpan[] {
  const found: BeatmapSpan[] = [];
  for (const span of spans) {
    const first = Math.max(span.start, from);
    const last = Math.min(span.end, to);
    if (last > first) {
      found.push({ start: start + (first - from) / rate, end: start + (last - from) / rate });
    }
  }
  return found;
}

/**
 * The stretches of element clip `clip` (video ms) where its element, of a type seen only at
 * `appears`, cannot be seen: it shows the replay it reads (`replay`), so it is seen where that is
 * at a beatmap time of `appears`. Null when nothing is unseen: the type is always seen, or the
 * clip reads no replay.
 */
export function unseenSpans(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<ElementClip>,
  appears: readonly BeatmapSpan[] | undefined,
): BeatmapSpan[] | null {
  if (appears === undefined || clip.replay === null) return null;
  const rate = timeline.clockRate;
  const end = clipEnd(clip, rate);
  const reads = clip.replay.inPoint;
  const seen = replayVideoSpans(
    clip.start,
    reads,
    reads + (end - clip.start) * rate,
    rate,
    appears,
  );
  const unseen: BeatmapSpan[] = [];
  let at = clip.start;
  for (const span of seen) {
    if (span.start > at) unseen.push({ start: at, end: span.start });
    at = Math.max(at, span.end);
  }
  if (end > at) unseen.push({ start: at, end });
  return unseen;
}
