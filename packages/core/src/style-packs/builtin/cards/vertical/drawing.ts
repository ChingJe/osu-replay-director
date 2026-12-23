import type { StyleNode, StyleParam } from '../../../types.ts';
import type { PartContext } from '../parts/index.ts';
import { ONE_LINE_FLOOR } from '../../shared.ts';

/** Where the cards stand, px of the 1080 × 1920 frame: between what a phone has at the sides. */
export const LEFT = 192;
export const WIDTH = 696;
export const CENTRE = LEFT + WIDTH / 2;
/** How far right a text may reach beside the buttons of a phone, px of the frame. */
const TEXT_END = 880;
/** The room of a centred line, and of one from `LEFT` on. */
export const CENTRED_ROOM = 2 * (TEXT_END - CENTRE);
export const TEXT_WIDTH = TEXT_END - LEFT;

/** The least size of a text that is cut, px of the frame. */
const LEAST_CUT = 26;

/** The least a line of `size` px that can be cut is shrunk to. */
export function cutFloor(size: number): { readonly minShrink: number } {
  return { minShrink: Math.max(ONE_LINE_FLOOR, Math.ceil((LEAST_CUT / size) * 1000) / 1000) };
}

export interface VerticalCardDrawing {
  readonly describes: string;
  /** Options of the results card in this look alone. */
  readonly resultsParams?: readonly StyleParam[];
  readonly nodes: (context: PartContext) => StyleNode[];
}
