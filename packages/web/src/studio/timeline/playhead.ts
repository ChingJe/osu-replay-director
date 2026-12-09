/**
 * Where a playback's time is in the video: the video time of beatmap time `time` in the plays of
 * the edit time line, so that the studio's playhead follows the player while it plays.
 */

import type { EditTimeline } from '@ord/core/edit';
import { enabledPlays } from './regions.ts';

/**
 * The video time at which beatmap time `time` is shown: in an enabled playfield clip that contains
 * it, on a track that draws (`enabledPlays`, bottom track first); null when no enabled playfield
 * does. When the same replay time appears more than once in the video, the appearance nearest to
 * video time `near` is the one (the first one without `near`), so that a moment of the play stays
 * in the appearance the playhead is in.
 */
export function videoTimeOfBeatmap(
  timeline: Readonly<EditTimeline>,
  time: number,
  near?: number,
): number | null {
  let best: number | null = null;
  for (const entry of enabledPlays(timeline)) {
    if (time < entry.inPoint || time > entry.outPoint) continue;
    const at = entry.start + (time - entry.inPoint) / timeline.clockRate;
    if (near === undefined) return at;
    if (best === null || Math.abs(at - near) < Math.abs(best - near)) best = at;
  }
  return best;
}
