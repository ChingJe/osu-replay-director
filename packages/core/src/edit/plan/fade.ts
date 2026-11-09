/**
 * Fades of the picture: a clip's own fade in and out, and the fade to black at the two ends of an
 * exported range. Plain IEEE arithmetic, so that the preview and the export compute the same
 * value for the same time.
 */

import { clipDuration } from '../clips.ts';
import type { VideoClip } from '../edit-timeline.ts';
import { clampMaxWins } from './window-math.ts';

/**
 * The factor a clip's fades give its opacity at video time `t`: 1 outside the fades, rising
 * linearly from 0 over the fade in and falling to 0 over the fade out (the product when both
 * apply, as when the clip is shorter than the two together would suggest). A clip without fades
 * always gives exactly 1. `t` may lie outside the clip (a crossfade draws a clip past its ends):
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

/**
 * How much black the exported range puts over the picture at video time `t`: 1 at the range's
 * first instant, falling linearly to 0 over `fadeMs`, and rising again over the last `fadeMs`
 * before its end. Each fade lasts at most half the range. 0 without a range or with `fadeMs` 0.
 * The range is cut to the video (`videoMs` long) first, as the sound's is (`audioSchedule`), so
 * that a range reaching past the end of the video fades at the video's end, picture and sound alike.
 */
export function fadeToBlack(
  range: Readonly<{ start: number; end: number; fadeMs: number }> | null,
  t: number,
  videoMs: number,
): number {
  if (range === null || range.fadeMs === 0) return 0;
  const start = Math.min(videoMs, Math.max(0, range.start));
  const end = Math.min(videoMs, Math.max(start, range.end));
  const length = Math.min(range.fadeMs, (end - start) / 2);
  if (!(length > 0)) return 0;
  const shown = Math.min(
    clampMaxWins((t - start) / length, 0, 1),
    clampMaxWins((end - t) / length, 0, 1),
  );
  return 1 - shown;
}
