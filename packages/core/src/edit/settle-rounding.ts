/**
 * The rounding errors of a time line's arithmetic, taken out before it is checked. What moves and
 * cuts clips compares times with `TIME_EPSILON`, while the check of a time line takes a start of 0,
 * the length limits and the room for fades exactly: a clip closed up to the start of the video can
 * come to -4e-12, and one of 100 ms taken to another speed and back to 99.99999999999. Run after
 * whatever makes or changes clips (the edits, fitting to a changed play, laying a layout preset's
 * tracks), and on a stored time line that does not pass.
 */

import { clipDuration, fitFades, TIME_EPSILON } from './clips.ts';
import type { AudioClip, EditTimeline, VideoClip } from './edit-timeline.ts';
import { lengthLimits } from './length-limits.ts';
import { MIN_SEGMENT_MS } from './play-facts.ts';

function settleClip(clip: VideoClip | AudioClip, clockRate: number): void {
  if (clip.start < 0 && clip.start >= -TIME_EPSILON) clip.start = 0;
  if ('duration' in clip) {
    const { min, max } = lengthLimits(clip, clockRate);
    if (clip.duration < min && clip.duration >= min - TIME_EPSILON) clip.duration = min;
    if (clip.duration > max && clip.duration <= max + TIME_EPSILON) clip.duration = max;
  } else if ('outPoint' in clip) {
    const short = MIN_SEGMENT_MS - (clip.outPoint - clip.inPoint);
    // Twice what is missing: the sum is rounded too, and can come out short again.
    if (short > 0 && short <= TIME_EPSILON * clockRate) clip.outPoint += 2 * short;
  }
  const length = clipDuration(clip, clockRate);
  const over = clip.fadeInMs + clip.fadeOutMs - length;
  if (over > 0 && over <= TIME_EPSILON) fitFades(clip, length);
}

/** Settles the clips of `timeline` in place; only those of the tracks `only`, when given. */
export function settleTimelineRounding(timeline: EditTimeline, only?: ReadonlySet<string>): void {
  for (const track of [...timeline.video, ...timeline.audio]) {
    if (only !== undefined && !only.has(track.id)) continue;
    for (const clip of track.clips) settleClip(clip, timeline.clockRate);
  }
}
