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
 * The narrowest a pack lays its columns out, in its own pixels, however narrow its box is (a
 * classic style's narrow box kept when the style changes, say): below this the texts would run
 * into each other, so the pack keeps its width and the rest hangs out of the box to the right.
 */
const MIN_FIT_WIDTH: Partial<Record<SetElementType, number>> = {
  strainGraph: 260,
  leaderboard: 304,
  keys: 240,
};

/** The variables of a pack that fills its box: the scale and the width and shift it implies. */
export function fitVars(type: SetElementType): Record<string, string> {
  const { width, height } = SET_BOXES[type];
  return {
    fitScale: `box.height / ${height}`,
    fitWidth: `max(${MIN_FIT_WIDTH[type] ?? 0}, box.width / var(--fitScale))`,
    fitShift: `var(--fitWidth) - ${width}`,
  };
}

/** `children` drawn at the pack's scale, from the box's top left corner. */
export function fitRoot(children: readonly StyleNode[]): StyleNode[] {
  return [
    {
      type: 'group',
      id: 'fit',
      scale: 'var(--fitScale)',
      origin: [0, 0],
      children: [...children],
    },
  ];
}
