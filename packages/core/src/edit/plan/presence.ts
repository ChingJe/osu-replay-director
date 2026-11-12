/**
 * What one video track shows at one instant: its enabled clip at that time, or nothing.
 */

import { clipEnd, TIME_EPSILON } from '../clips.ts';
import type { VideoClip, VideoTrack } from '../edit-timeline.ts';

/** Where the clip at `index` ends: at the next clip's start when they touch (within rounding). */
function endOf(clips: readonly VideoClip[], index: number, clockRate: number): number {
  const end = clipEnd(clips[index]!, clockRate);
  const next = clips[index + 1];
  return next !== undefined && Math.abs(end - next.start) <= TIME_EPSILON ? next.start : end;
}

/**
 * The clip `track` shows at video time `t`: the enabled clip with `start ≤ t < end`; null when
 * there is none (empty time, which is transparent). A disabled clip is empty time.
 */
export function clipAt(
  track: Readonly<VideoTrack>,
  clockRate: number,
  t: number,
): VideoClip | null {
  const clips = track.clips;
  let found: VideoClip | null = null;
  for (let index = 0; index < clips.length; index++) {
    const clip = clips[index]!;
    // Sorted by start.
    if (clip.start > t) break;
    if (clip.disabled) continue;
    if (t < endOf(clips, index, clockRate)) found = clip;
  }
  return found;
}
