/**
 * The box a clip is drawn in before its own transform, as the edits that move or size it need it.
 */

import type { LayoutRect } from '../../styles/reference-frame.ts';
import { REFERENCE_FRAME } from '../../styles/reference-frame.ts';
import type { VideoClip } from '../edit-timeline.ts';
import { lookKey } from '../clip-look.ts';
import { quoted, refuse } from './draft.ts';
import type { Draft } from './draft.ts';

/**
 * A clip's box before its own transform: its `rect`, or the one drawn when that is null (cards,
 * failure effects and backgrounds fill the frame); refuses when the picture has no place for it.
 */
export function boxOf(draft: Draft, clip: Readonly<VideoClip>): LayoutRect {
  if (clip.transform.rect !== null) return clip.transform.rect;
  if (
    clip.kind === 'scene' ||
    clip.kind === 'fail' ||
    clip.kind === 'background' ||
    clip.kind === 'storyboard'
  ) {
    return REFERENCE_FRAME_RECT;
  }
  const rect = draft.ctx.resolvedRects.get(clip.kind === 'element' ? lookKey(clip) : 'playfield');
  if (rect === undefined) refuse(`${quoted(clip)} has no place on the picture to start from`);
  return rect;
}

/** The frame of the reference picture: the box of cards and failure effects. */
const REFERENCE_FRAME_RECT: Readonly<LayoutRect> = Object.freeze({
  x: 0,
  y: 0,
  width: REFERENCE_FRAME.width,
  height: REFERENCE_FRAME.height,
});
