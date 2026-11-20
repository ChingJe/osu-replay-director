/**
 * The history of the pp for `transition()`: `pp` and `pp.fcNow` change in a step at each of the
 * play's pp points (`PlayPerformance.points`), which the helper computes after the play is
 * loaded, so they are made when the first frame asks with the points known.
 */

import type { PlayPerformance } from '../../api-performance.ts';
import type { WidgetSources } from '../../widgets/widget-data.ts';
import type { TrackSource, ValueTrack } from './play-data.ts';

/**
 * The tracks of `pp` (0 before the first point) and `pp.fcNow` (the SS pp before it), as the
 * widgets show them: the points up to where the play is marked failed, none after.
 */
function performanceTracks(
  performance: PlayPerformance,
  failedAt: number | null,
): { pp: ValueTrack; fcNow: ValueTrack } {
  const points = performance.points.filter((point) => failedAt === null || point.time <= failedAt);
  const times = points.map((point) => point.time);
  return {
    pp: { initial: 0, times, values: points.map((point) => point.pp) },
    fcNow: { initial: performance.ssPp, times, values: points.map((point) => point.fcPp) },
  };
}

/**
 * The track sources for the pp's two values, from the sources the playback has now (`sources` is
 * read at each ask): null until the points are known, then made once for them.
 */
export function performanceTrackSources(
  sources: () => Readonly<WidgetSources> | null,
): Record<string, TrackSource> {
  let made: {
    performance: PlayPerformance;
    failedAt: number | null;
    tracks: ReturnType<typeof performanceTracks>;
  } | null = null;
  const current = (): typeof made => {
    const now = sources();
    const performance = now?.performance;
    if (now == null || performance == null) return null;
    // Loading more of the sources (pictures) makes new sources of the same points.
    if (made === null || made.performance !== performance || made.failedAt !== now.markedFailTime) {
      made = {
        performance,
        failedAt: now.markedFailTime,
        tracks: performanceTracks(performance, now.markedFailTime),
      };
    }
    return made;
  };
  return {
    pp: () => current()?.tracks.pp ?? null,
    'pp.fcNow': () => current()?.tracks.fcNow ?? null,
  };
}
