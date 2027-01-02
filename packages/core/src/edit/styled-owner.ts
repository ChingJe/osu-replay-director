import type { FrameShape } from '../styles/reference-frame.ts';
import type { StyledOwner } from '../styles/registry.ts';
import type { ElementClip, SceneClip } from './edit-timeline.ts';

type Styled =
  | Readonly<Pick<ElementClip, 'kind' | 'type' | 'styleId' | 'options'>>
  | Readonly<Pick<SceneClip, 'kind' | 'scene' | 'styleId' | 'options'>>;

/** What the style of `clip`, in a video of `shape`, is resolved by. */
export function styledOwnerOf(clip: Styled, shape: FrameShape): StyledOwner {
  return {
    type: clip.kind === 'scene' ? clip.scene : clip.type,
    styleId: clip.styleId,
    options: clip.options,
    shape,
  };
}
