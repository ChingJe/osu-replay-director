/**
 * When an element can be seen. Some elements are on screen only at certain moments of the play
 * (the skip button, the countdown): their types declare the beatmap time it is (`Appearances` in
 * the play facts, made by `playAppearances`), and from that a new time line puts their clips only
 * there (`elementClips`) and the timeline view shows the rest of a longer clip as unseen
 * (`unseenSpans`).
 */

import type { ProcessedBeatmap } from '../objects/types.ts';
import { countdownSections } from '../game/countdown-sections.ts';
import { skipTargetTime } from '../game/game.ts';
import { clipEnd } from './clips.ts';
import type { EditTimeline, ElementClip, PlayfieldClip } from './edit-timeline.ts';
import type { Appearances, BeatmapSpan } from './play-facts.ts';

/**
 * Facts for a layout change that makes no new clip (hiding the HUD only disables clips): nothing
 * says when an element is seen, so none is left out.
 */
export const ALWAYS_SEEN: Appearances = Object.freeze({});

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
export function gameplayVideoSpans(
  clip: Readonly<PlayfieldClip>,
  rate: number,
  spans: readonly BeatmapSpan[],
): BeatmapSpan[] {
  const found: BeatmapSpan[] = [];
  for (const span of spans) {
    const from = Math.max(span.start, clip.inPoint);
    const to = Math.min(span.end, clip.outPoint);
    if (to > from) {
      found.push({
        start: clip.start + (from - clip.inPoint) / rate,
        end: clip.start + (to - clip.inPoint) / rate,
      });
    }
  }
  return found;
}

/**
 * The stretches of element clip `clip` (video ms) where its element, of a type seen only at
 * `appears`, cannot be seen: it shows what the track it follows plays, so it is seen where that
 * track plays a beatmap time of `appears`. Null when nothing is unseen: the type is always seen,
 * or the clip is on its own (not following a track).
 */
export function unseenSpans(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<ElementClip>,
  appears: readonly BeatmapSpan[] | undefined,
): BeatmapSpan[] | null {
  if (appears === undefined || clip.follows === null) return null;
  const track = timeline.video.find((entry) => entry.id === clip.follows);
  const end = clipEnd(clip, timeline.clockRate);
  const seen: BeatmapSpan[] = [];
  for (const played of track?.clips ?? []) {
    if (played.kind !== 'playfield' || played.disabled) continue;
    for (const span of gameplayVideoSpans(played, timeline.clockRate, appears)) {
      const from = Math.max(span.start, clip.start);
      const to = Math.min(span.end, end);
      if (to > from) seen.push({ start: from, end: to });
    }
  }
  seen.sort((a, b) => a.start - b.start);
  const unseen: BeatmapSpan[] = [];
  let at = clip.start;
  for (const span of seen) {
    if (span.start > at) unseen.push({ start: at, end: span.start });
    at = Math.max(at, span.end);
  }
  if (end > at) unseen.push({ start: at, end });
  return unseen;
}
