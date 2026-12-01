/**
 * How the packs that fill their box (`FILL_TYPES`) are laid out: at the scale the box's height
 * gives them, across the box's width at that scale. A pack writes its places in the pixels of its
 * natural box (`SET_BOXES`) and reads the box through `FIT_WIDTH` and the natural height, never
 * `box.width` or `box.height`, which are the clip's own and unscaled.
 */

import type { StyleNode } from '../../types.ts';
import { SET_BOXES } from './geometry.ts';
import type { SetElementType } from './geometry.ts';

/** The width of the box in the pack's own pixels: the box's width at the pack's scale. */
export const FIT_WIDTH = 'var(--fitWidth)';

/**
 * How much wider (or narrower, when negative) the box is than the natural one, in the pack's own
 * pixels: what a column that keeps its distance from the right edge moves by.
 */
export const FIT_SHIFT = 'var(--fitShift)';

/**
 * The variables of a pack that fills its box: the scale and the width and shift it implies. The
 * width is never below the natural one: a narrower box (a key overlay's, kept when the style
 * changes) would run the columns, which are designed for that width, into each other, so the pack
 * keeps its width and the rest hangs out of the box.
 */
export function fitVars(type: SetElementType): Record<string, string> {
  const { width, height } = SET_BOXES[type];
  return {
    fitScale: `box.height / ${height}`,
    fitWidth: `max(${width}, box.width / var(--fitScale))`,
    fitShift: `var(--fitWidth) - ${width}`,
  };
}

/**
 * `children` drawn at the pack's scale, from the box's top left corner; the keys, whose columns
 * stand at the right edge, from the right edge, so that what hangs out of a box that is too
 * narrow goes to the left, not off the frame's right edge.
 */
export function fitRoot(type: SetElementType, children: readonly StyleNode[]): StyleNode[] {
  return [
    {
      type: 'group',
      id: 'fit',
      ...(type === 'keys' ? { x: 'min(0, box.width - var(--fitWidth) * var(--fitScale))' } : {}),
      scale: 'var(--fitScale)',
      origin: [0, 0],
      children: [...children],
    },
  ];
}
