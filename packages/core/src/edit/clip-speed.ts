/**
 * Which clips have a speed of their own: a video clip and a sound-file clip (a video's
 * sound included). The others have none: gameplay runs at the replay's rate, and cards, effects,
 * pictures and text play no file.
 */

import type { StyleRegistry } from '../styles/registry.ts';
import type { AudioClip, ElementClip, MediaAudioClip, VideoClip } from './edit-timeline.ts';
import { elementClipFile } from './element-look.ts';

/** A clip that plays a file at a speed. */
export type SpeedClip = ElementClip | MediaAudioClip;

/** Why `clip` has no speed, for the user; null when it has one. */
export function noSpeedReason(clip: Readonly<VideoClip | AudioClip>): string | null {
  switch (clip.kind) {
    case 'media':
      return null;
    case 'playfield':
    case 'gameplayAudio':
      return 'Gameplay runs at the replay’s rate';
    case 'song':
      return 'The song follows the replay’s rate';
    case 'storyboardAudio':
      return 'The storyboard follows the replay’s rate';
    case 'scene':
    case 'fail':
    case 'background':
    case 'storyboard':
      return 'Cards and effects have no speed';
    case 'element':
      return clip.type === 'video' ? null : 'Only a video has a speed; pictures and text do not';
  }
}

/** Whether `clip` plays a file at a speed of its own. */
export function hasSpeed(clip: Readonly<VideoClip | AudioClip>): clip is SpeedClip {
  return noSpeedReason(clip) === null;
}

/** File ms `clip` plays per video ms; 1 for a clip that has no speed of its own. */
export function speedOf(clip: Readonly<VideoClip | AudioClip>): number {
  if (clip.kind === 'element') return clip.media.speed;
  return clip.kind === 'media' ? clip.speed : 1;
}

/** What tells how long the file of a clip is. */
export interface FileLengths {
  readonly styles: StyleRegistry;
  /** ms, by hash; a file missing has none. */
  readonly mediaLengths: ReadonlyMap<string, number>;
}

/** The file ms a clip's file has, or undefined when it is not known or the clip loops (no end to reach). */
export function fileLimit(
  { styles, mediaLengths }: FileLengths,
  clip: Readonly<SpeedClip>,
): number | undefined {
  const loops = clip.kind === 'media' ? clip.loop : clip.options.loop === true;
  if (loops) return undefined;
  const hash = clip.kind === 'media' ? clip.source.asset.sha256 : elementClipFile(clip, styles);
  return hash === null ? undefined : mediaLengths.get(hash);
}
