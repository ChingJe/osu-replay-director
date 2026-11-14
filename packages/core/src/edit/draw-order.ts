/**
 * The order video tracks draw in.
 */

import type { EditTimeline } from './edit-timeline.ts';

/**
 * The order the video tracks draw in: their indexes in `video`, back to front. Each track draws by
 * `p = track.priority ?? 0`, sorted by `(p, index)`: a higher priority draws in front, an equal
 * one by position (higher up in front). So with no priority set the draw order is the position; a
 * positive priority draws in front of every track without one and a negative one behind them,
 * whatever the positions. Plain integer comparisons, independent of anything but the tracks.
 */
export function drawOrder(timeline: Readonly<EditTimeline>): number[] {
  const keys = timeline.video.map((track, index) => ({ index, priority: track.priority ?? 0 }));
  keys.sort((a, b) => a.priority - b.priority || a.index - b.index);
  return keys.map((key) => key.index);
}
