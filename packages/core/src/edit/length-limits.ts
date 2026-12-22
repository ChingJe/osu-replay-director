import type { AudioClip, VideoClip } from './edit-timeline.ts';
import { FAIL_CLIP_LIMITS, MIN_CLIP_MS, SCENE_CLIP_LIMITS } from './limits.ts';
import { MIN_SEGMENT_MS } from './play-facts.ts';

export function lengthLimits(
  clip: Readonly<VideoClip | AudioClip>,
  clockRate: number,
): { minVideoMs: number; maxVideoMs: number } {
  switch (clip.kind) {
    case 'playfield':
      return { minVideoMs: MIN_SEGMENT_MS / clockRate, maxVideoMs: Number.POSITIVE_INFINITY };
    case 'gameplayAudio':
      return clip.part === 'play'
        ? { minVideoMs: MIN_SEGMENT_MS / clockRate, maxVideoMs: Number.POSITIVE_INFINITY }
        : { minVideoMs: FAIL_CLIP_LIMITS.min, maxVideoMs: FAIL_CLIP_LIMITS.max };
    case 'scene':
      return { minVideoMs: SCENE_CLIP_LIMITS.min, maxVideoMs: SCENE_CLIP_LIMITS.max };
    case 'fail':
      return { minVideoMs: FAIL_CLIP_LIMITS.min, maxVideoMs: FAIL_CLIP_LIMITS.max };
    default:
      return { minVideoMs: MIN_CLIP_MS, maxVideoMs: Number.POSITIVE_INFINITY };
  }
}
