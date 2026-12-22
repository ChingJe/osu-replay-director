/**
 * The rounding errors of an edit's arithmetic, taken out of the clips it changed before they are
 * checked. Edits compare times with `TIME_EPSILON`, while the check of a time line takes a start
 * of 0, the length limits and the room for fades exactly: a clip closed up to the start of the
 * video can come to -4e-12, and half of a clip to 99.99999999999.
 */

import { clipDuration, fitFades, TIME_EPSILON } from '../clips.ts';
import { MIN_SEGMENT_MS } from '../play-facts.ts';
import type { AnyClip, Draft } from './draft.ts';
import { lengthLimits } from './geometry.ts';

function settle(clip: AnyClip, clockRate: number): void {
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

/** Settles the clips of the tracks the edit changed. */
export function settleRounding(draft: Draft): void {
  for (const track of [...draft.tl.video, ...draft.tl.audio]) {
    if (!draft.tracks.has(track.id)) continue;
    for (const clip of track.clips) settle(clip, draft.tl.clockRate);
  }
}
