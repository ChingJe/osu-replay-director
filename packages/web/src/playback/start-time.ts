import { PLAY_TAIL_MS, skipTargetTime } from '@ord/core';
import type { PlayExtent, ProcessedBeatmap } from '@ord/core';

/**
 * Beatmap time at which a play starts. It is never after 0, and earlier than
 * 0 (the music then joins late) when needed for
 *
 * - the beatmap's `AudioLeadIn`: the clock starts that long before the audio;
 * - the first object: the clock starts no later than the skip target,
 *   `first object - max(2000, preempt)`, so the first object always appears
 *   in full and the player gets at least two seconds to get ready.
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

/**
 * Where a playback starts from the beginning: `introStart`, or with "Skip intro automatically"
 * on, the intro's skip target (`skipTargetTime`) when it is later, which is where pressing skip
 * at the start would land. The player starts there, and an export's gameplay begins there
 * (after its intro cards), so both show the same.
 */
export function playbackStart(
  introStart: number,
  skipTarget: number | null,
  skipIntro: boolean,
): number {
  return skipIntro && skipTarget !== null && skipTarget > introStart ? skipTarget : introStart;
}

/**
 * The play's extent for the program, from what the player knows: where the playback starts
 * (`playbackStart`), the end of the last object, the fail and the mods' clock rate.
 */
export function playExtent(
  start: number,
  lastObjectEnd: number,
  failTime: number | null,
  clockRate: number,
): PlayExtent {
  const end = failTime ?? lastObjectEnd + PLAY_TAIL_MS * clockRate;
  return { start, end: Math.max(start + 1, end), failTime, clockRate };
}
