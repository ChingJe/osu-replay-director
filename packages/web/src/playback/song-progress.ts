/**
 * The song progress pie next to the accuracy, as in
 * stable: through the intro (from the play's start time to the first object)
 * it shows how much of the intro is left, then how far the play is from the
 * first object to the end of the last one. Breaks keep filling. Pure: a
 * function of the beatmap time alone, so seeks and frame steps need nothing.
 *
 * The progress follows osu!lazer's `SongProgress` (Copyright (c) ppy Pty Ltd,
 * MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import type { ProcessedBeatmap } from '@ord/core';
import type { SongProgressState } from '../render/types.ts';

/** The stretch the pie covers, in beatmap time. */
export interface SongProgressBounds {
  /** Start time of the play (its intro starts there). */
  readonly introStart: number;
  /** Time of the first object; null for a beatmap without objects. */
  readonly firstHit: number | null;
  /** End time of the last object. */
  readonly lastHit: number;
}

export function songProgressBounds(
  beatmap: ProcessedBeatmap,
  introStart: number,
): SongProgressBounds {
  const objects = beatmap.hitObjects;
  let first = Infinity;
  let last = -Infinity;
  for (const object of objects) {
    first = Math.min(first, object.time);
    last = Math.max(last, object.endTime);
  }
  return {
    introStart,
    firstHit: objects.length > 0 ? first : null,
    lastHit: objects.length > 0 ? last : introStart,
  };
}

/**
 * Progress at a beatmap time, after osu!lazer's `SongProgress`: the time is
 * held at the end of the last object; before the first object it is the
 * intro's progress (0 at the play's start, 1 at the first object), after it
 * the play's. Always between 0 and 1.
 */
export function songProgressAt(bounds: SongProgressBounds, time: number): SongProgressState {
  const { introStart, firstHit, lastHit } = bounds;
  if (firstHit === null) return { progress: 0, intro: false };
  const now = Math.min(time, lastHit);
  if (now < firstHit) {
    const duration = firstHit - introStart;
    const progress = duration > 0 ? (now - introStart) / duration : 1;
    return { progress: Math.min(1, Math.max(0, progress)), intro: true };
  }
  const duration = lastHit - firstHit;
  const progress = duration > 0 ? (now - firstHit) / duration : 0;
  return { progress: Math.min(1, Math.max(0, progress)), intro: false };
}
