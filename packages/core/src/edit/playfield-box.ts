import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from '../objects/playfield.ts';
import { LAYOUT_RECT_LIMITS } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import type { ClipTransform } from './edit-timeline.ts';

/** The box the play is drawn in when its clip has `rect`: the width sets the size, and the height is 4:3. */
export function drawnPlayfieldBox({ x, y, width }: Readonly<LayoutRect>): LayoutRect {
  const height = Math.max(
    LAYOUT_RECT_LIMITS.size.min,
    (width * PLAYFIELD_HEIGHT) / PLAYFIELD_WIDTH,
  );
  return { x, y, width, height };
}

export function withDrawnPlayfield(transform: Readonly<ClipTransform>): ClipTransform {
  const { rect } = transform;
  return { ...transform, rect: rect === null ? null : drawnPlayfieldBox(rect) };
}
