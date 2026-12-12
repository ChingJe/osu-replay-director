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

/** The packs that fill their box with a single row that fits itself to any width: no columns, so no least width. */
const ROWS: readonly SetElementType[] = ['mods'];

/**
 * The least width, in the pack's own pixels, that a leaderboard taller than its natural height is
 * laid out across. At scale 1.06 (a box 424 high) the natural 304 px would be 322 px wide, 6 past
 * a 316 px box; so a taller box may be laid out across less than 304 px, down to about 2 % less.
 * What is narrower than this hangs out of the box, as it always did.
 */
const BOARD_FLOOR_WIDTH = 298;

/**
 * The least width, in the pack's own pixels, a pack of `type` is laid out across, as an expression
 * of the scale `fitScale`. A narrower box would run the columns, which are designed for the
 * natural width, into each other, so the pack keeps its width and the rest hangs out of the box.
 * Only the leaderboard gives way, and only above its natural height (scale above 1), where the
 * natural width at that scale would no longer fit the box the layout presets give it: it may be
 * squeezed to its natural width over the scale, but not below `BOARD_FLOOR_WIDTH`. At or below
 * its natural height (every box a project stored before the layout presets' box was taller, and
 * the natural one) the minimum is the natural width, so those are drawn as they always were.
 * The row of mods has no columns: it is as wide as its mods are and is drawn smaller as a whole
 * when the box is narrower than that, so it has no least width (`ROWS`).
 */
function leastWidth(type: SetElementType, naturalWidth: number): string {
  if (ROWS.includes(type)) return '1';
  if (type !== 'leaderboard') return String(naturalWidth);
  return `var(--fitScale) <= 1 ? ${naturalWidth} : max(${BOARD_FLOOR_WIDTH}, ${naturalWidth} / var(--fitScale))`;
}

/**
 * The variables of a pack that fills its box: the scale and the width and shift it implies. The
 * width is never below the least one of the type (`leastWidth`).
 */
export function fitVars(type: SetElementType): Record<string, string> {
  const { width, height } = SET_BOXES[type];
  return {
    fitScale: `box.height / ${height}`,
    fitLeast: leastWidth(type, width),
    fitWidth: 'max(var(--fitLeast), box.width / var(--fitScale))',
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
