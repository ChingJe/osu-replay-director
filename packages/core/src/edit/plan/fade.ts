/**
 * Fades of the picture: a clip's own fade in and out. Plain IEEE arithmetic, so that the preview and the export compute the same
 * value for the same time.
 */

import { clipDuration } from '../clips.ts';
import type { VideoClip } from '../edit-timeline.ts';
import { clampMaxWins } from './window-math.ts';

/**
 * The factor a clip's fades give its opacity at video time `t`: 1 outside the fades, rising
 * linearly from 0 over the fade in and falling to 0 over the fade out (the product when both
 * apply, as when the clip is shorter than the two together would suggest). A clip without fades
 * always gives exactly 1. `t` may lie outside the clip (a subframe a little past its ends):
 * the factor then stays within 0 to 1.
 */
export function clipFade(clip: Readonly<VideoClip>, clockRate: number, t: number): number {
  const { fadeInMs, fadeOutMs } = clip;
  if (fadeInMs === 0 && fadeOutMs === 0) return 1;
  const rel = t - clip.start;
  let factor = 1;
  if (fadeInMs > 0) factor = clampMaxWins(rel / fadeInMs, 0, 1);
  if (fadeOutMs > 0) {
    factor *= clampMaxWins((clipDuration(clip, clockRate) - rel) / fadeOutMs, 0, 1);
  }
  return factor;
}
