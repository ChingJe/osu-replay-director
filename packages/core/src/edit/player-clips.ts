/** Which clips of a time line show the player: what the studio's "select the clips that show it" picks. */

import type { StyleRegistry } from '../styles/registry.ts';
import { styledClipsOf } from './card-look.ts';
import type { EditTimeline, ElementClip, SceneClip } from './edit-timeline.ts';
import { playerFieldsOf } from '../scenes/stored-options.ts';
import { shapeOf } from './frame-shape.ts';
import { styledOwnerOf } from './styled-owner.ts';

/** The clips of `timeline` (elements and cards) whose style shows some value of the player. */
export function clipsShowingPlayer(
  timeline: Pick<EditTimeline, 'video' | 'shape'>,
  styles: StyleRegistry,
): (ElementClip | SceneClip)[] {
  const shape = shapeOf(timeline);
  return styledClipsOf(timeline).filter(
    (clip) => playerFieldsOf(styles, styledOwnerOf(clip, shape)).length > 0,
  );
}
