/**
 * Where a playback's time is in the video: the video time of beatmap time `time` in the plays of
 * the edit time line, so that the studio's playhead follows the player while it plays.
 */

import type { EditTimeline } from '@ord/core/edit';

/**
 * The video time at which beatmap time `time` is shown: in the first enabled play (the main
 * track's before the others) that contains it; null when no enabled play does.
 */
export function videoTimeOfBeatmap(timeline: Readonly<EditTimeline>, time: number): number | null {
  const rate = timeline.clockRate;
  const main = timeline.video.find((track) => track.id === 'main');
  const tracks =
    main === undefined ? timeline.video : [main, ...timeline.video.filter((t) => t !== main)];
  for (const track of tracks) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'gameplay' || clip.disabled) continue;
      if (time >= clip.inPoint && time <= clip.outPoint) {
        return clip.start + (time - clip.inPoint) / rate;
      }
    }
  }
  return null;
}
