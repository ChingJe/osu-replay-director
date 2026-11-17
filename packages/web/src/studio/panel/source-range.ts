/**
 * Where a clip is in its file, for the inspector's Source rows: how long the clip lasts on the
 * timeline and the file's time where it ends (its Source out).
 */

import { clipEnd } from '@ord/core/edit';
import type { AudioClip, VideoClip } from '@ord/core/edit';

export interface SourceRange {
  /** How long the clip lasts, video ms. */
  readonly lasts: number;
  /** The time in the file where the clip ends, ms. */
  readonly out: number;
  /** File ms played per video ms. */
  readonly covers: number;
}

/**
 * The range of `clip`, which starts at `inPoint` in its file. A song played at the play's speed
 * and a file's clip at its speed cover that much more of the file in the time they last; the
 * rest play the file at its own speed.
 */
export function sourceRange(
  clip: Readonly<VideoClip | AudioClip>,
  inPoint: number,
  clockRate: number,
): SourceRange {
  const lasts = clipEnd(clip, clockRate) - clip.start;
  let covers = 1;
  if (clip.kind === 'song' && clip.speed === 'play') covers = clockRate;
  else if (clip.kind === 'media') covers = clip.speed;
  else if (clip.kind === 'element') covers = clip.media.speed;
  return { lasts, out: inPoint + lasts * covers, covers };
}
