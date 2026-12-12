/** Which clips of a time line show the player: what the studio's "select the clips that show it" picks. */

import type { StyleRegistry } from '../styles/registry.ts';
import { styledClipsOf } from './card-look.ts';
import type { EditTimeline, ElementClip, SceneClip } from './edit-timeline.ts';
import { playerFieldsOf } from '../scenes/stored-options.ts';

/** The clips of `timeline` (elements and cards) whose style shows some value of the player. */
export function clipsShowingPlayer(
  timeline: Pick<EditTimeline, 'video'>,
  styles: StyleRegistry,
): (ElementClip | SceneClip)[] {
  return styledClipsOf(timeline).filter(
    (clip) =>
      playerFieldsOf(styles, {
        type: clip.kind === 'scene' ? clip.scene : clip.type,
        styleId: clip.styleId,
        options: clip.options,
      }).length > 0,
  );
}
