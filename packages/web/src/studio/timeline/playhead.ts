/**
 * Where a playback's time is in the video: the video time of beatmap time `time` in the plays of
 * the edit time line, so that the studio's playhead follows the player while it plays.
 */

import type { EditTimeline } from '@ord/core/edit';
import { enabledPlays } from './regions.ts';

/**
 * The video time at which beatmap time `time` is shown: in the first enabled play (the main
 * track's before the others) that contains it; null when no enabled play does. The plays are
 * those of `regions` (enabled clips on tracks and groups that draw).
 */
export function videoTimeOfBeatmap(timeline: Readonly<EditTimeline>, time: number): number | null {
  const onMain = new Set(
    timeline.video.find((track) => track.id === 'main')?.clips.map((clip) => clip.id) ?? [],
  );
  const plays = enabledPlays(timeline).filter(
    (clip) => time >= clip.inPoint && time <= clip.outPoint,
  );
  const clip = plays.find((entry) => onMain.has(entry.id)) ?? plays[0];
  return clip === undefined ? null : clip.start + (time - clip.inPoint) / timeline.clockRate;
}
