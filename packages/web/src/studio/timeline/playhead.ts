/**
 * Where a playback's time is in the video: the video time of beatmap time `time` in the plays of
 * the edit time line, so that the studio's playhead follows the player while it plays.
 */

import type { EditTimeline } from '@ord/core/edit';
import { enabledPlays } from './regions.ts';

/**
 * The video time at which beatmap time `time` is shown: in the first enabled playfield clip that
 * contains it, on the lowest track that has one; null when no enabled playfield does. The
 * playfields are those of `enabledPlays` (enabled clips on tracks and groups that draw), bottom
 * track first.
 */
export function videoTimeOfBeatmap(timeline: Readonly<EditTimeline>, time: number): number | null {
  const clip = enabledPlays(timeline).find(
    (entry) => time >= entry.inPoint && time <= entry.outPoint,
  );
  return clip === undefined ? null : clip.start + (time - clip.inPoint) / timeline.clockRate;
}
