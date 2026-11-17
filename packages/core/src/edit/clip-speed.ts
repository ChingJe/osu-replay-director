/**
 * Which clips have a speed of their own: a video element's clip and a sound-file clip (a video's
 * sound included). The others have none: gameplay runs at the replay's rate, and cards, effects,
 * pictures and text play no file.
 */

import type { VideoLayout } from '../layout/layout.ts';
import type { AudioClip, ElementClip, MediaAudioClip, VideoClip } from './edit-timeline.ts';

/** A clip that plays a file at a speed. */
export type SpeedClip = ElementClip | MediaAudioClip;

/** Why `clip` has no speed, for the user; null when it has one. */
export function noSpeedReason(
  layout: Readonly<VideoLayout>,
  clip: Readonly<VideoClip | AudioClip>,
): string | null {
  switch (clip.kind) {
    case 'media':
      return null;
    case 'playfield':
    case 'gameplayAudio':
      return 'Gameplay runs at the replay’s rate';
    case 'song':
      return 'The song follows the replay’s rate';
    case 'scene':
    case 'fail':
    case 'background':
      return 'Cards and effects have no speed';
    case 'element': {
      const type = layout.elements.find((entry) => entry.id === clip.elementId)?.type;
      return type === 'video' ? null : 'Only a video has a speed; pictures and text do not';
    }
  }
}

/** Whether `clip` plays a file at a speed of its own. */
export function hasSpeed(
  layout: Readonly<VideoLayout>,
  clip: Readonly<VideoClip | AudioClip>,
): clip is SpeedClip {
  return noSpeedReason(layout, clip) === null;
}

/** File ms `clip` plays per video ms; 1 for a clip that has no speed of its own. */
export function speedOf(clip: Readonly<VideoClip | AudioClip>): number {
  if (clip.kind === 'element') return clip.media.speed;
  return clip.kind === 'media' ? clip.speed : 1;
}
