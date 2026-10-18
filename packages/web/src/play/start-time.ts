import { skipTargetTime } from '@ord/core';
import type { ProcessedBeatmap } from '@ord/core';

/**
 * Beatmap time at which a play starts. It is never
 * after 0, and earlier than 0 (the music then joins late) when needed for
 *
 * - the beatmap's `AudioLeadIn`: the clock starts that long before the audio;
 * - the first object: the clock starts no later than the skip target,
 *   `first object - max(2000, preempt)` (the skip target), so the first object always
 *   appears in full and the player gets at least two seconds to get ready.
 *
 * Starting exactly at the skip target means there is nothing to skip, so the
 * skip button only shows for intros that are longer than this minimum.
 */
export function playStartTime(beatmap: ProcessedBeatmap, audioLeadIn: number): number {
  const leadIn = Number.isFinite(audioLeadIn) ? Math.max(0, audioLeadIn) : 0;
  const skipTarget = skipTargetTime(beatmap) ?? 0;
  // `+ 0` turns the -0 of a zero lead-in into 0.
  return Math.min(0, -leadIn, skipTarget) + 0;
}
