/** How short and how long a clip may be, kind by kind. */

import type { AudioClip, VideoClip } from './edit-timeline.ts';
import { FAIL_CLIP_LIMITS, MIN_CLIP_MS, SCENE_CLIP_LIMITS } from './limits.ts';
import { MIN_SEGMENT_MS } from './play-facts.ts';

/** The shortest and longest a clip may be, video ms. */
export function lengthLimits(
  clip: Readonly<VideoClip | AudioClip>,
  clockRate: number,
): { min: number; max: number } {
  switch (clip.kind) {
    case 'playfield':
      return { min: MIN_SEGMENT_MS / clockRate, max: Number.POSITIVE_INFINITY };
    case 'gameplayAudio':
      return clip.part === 'play'
        ? { min: MIN_SEGMENT_MS / clockRate, max: Number.POSITIVE_INFINITY }
        : { min: FAIL_CLIP_LIMITS.min, max: FAIL_CLIP_LIMITS.max };
    case 'scene':
      return { min: SCENE_CLIP_LIMITS.min, max: SCENE_CLIP_LIMITS.max };
    case 'fail':
      return { min: FAIL_CLIP_LIMITS.min, max: FAIL_CLIP_LIMITS.max };
    default:
      return { min: MIN_CLIP_MS, max: Number.POSITIVE_INFINITY };
  }
}
