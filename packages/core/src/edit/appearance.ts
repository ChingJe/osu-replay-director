/**
 * When an element can be seen. Some elements are on screen only at certain moments of the play
 * (the skip button, the countdown): their types declare the beatmap time it is (`Appearances` in
 * the play facts, made by `playAppearances`), and from that a new time line puts their clips only
 * there (`elementClips`).
 */

import type { ProcessedBeatmap } from '../objects/types.ts';
import { countdownSections } from '../game/countdown-sections.ts';
import { skipTargetTime } from '../game/game.ts';
import type { GameplayClip } from './edit-timeline.ts';
import type { Appearances, BeatmapSpan } from './play-facts.ts';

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

/** The video times at which gameplay clip `clip` plays the beatmap times `spans`, in order. */
export function gameplayVideoSpans(
  clip: Readonly<GameplayClip>,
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
