/** The tokens of the rank chase (`rank-chase.ts`): the set's leaderboard with two chips at the play's row. */

import type { PlateInk } from './token-types.ts';

export interface ChaseTokens {
  readonly shape: ChaseShape;
}

/** How a set draws the chips, by `kind` as the set's leaderboard. */
export type ChaseShape = ChasePlain;

/**
 * What a chip of any kind has. Sizes are as the chips are drawn in the box of the built-in layout
 * preset (the leaderboard's is taller than its natural box, see `geometry.ts`).
 */
export interface ChaseSizes {
  readonly height: number;
  /**
   * How far above the edge between the two rows a chip's middle is (below it when negative): the
   * middle of the room between the ink of the two rows' texts, which is not quite at the edge.
   */
  readonly lift: number;
  /** The gap's size, px, and its weight when it is far and when it is near. */
  readonly size: number;
  readonly weight: number;
  readonly nearWeight: number;
  /**
   * The chip's size follows the rows' as they shrink (many rows in the box), but its text is
   * never drawn below `minSize` px, and the chip is never lower than `minHeight` px: where the
   * rows leave less room than that between the ink of their texts and `clearance` px either side
   * of the chip, the chips are not drawn.
   */
  readonly minSize: number;
  readonly minHeight: number;
  readonly clearance: number;
  /**
   * How high the ink of one row's texts is, from the top of the first to the bottom of the last,
   * px of a row at its full size: what the rows leave of their height between one row's ink and
   * the next's is the room a chip has.
   */
  readonly inkSpan: number;
  /** The unit written after a gap in pp (a score's gap has none). */
  readonly ppUnit: string;
  /**
   * How far from a whole row apart the play's row and a neighbour may be with the chip still
   * shown, in rows: the chip fades out over that much, so it never stands over a row that moves.
   */
  readonly fade: number;
}

/** A rectangle with round corners at the right edge of the box. */
export interface ChasePlain extends ChaseSizes {
  readonly kind: 'plain';
  readonly radius: number;
  /** The room either side of the text that a chip is wider by; the text ends `right` px before the chip's right edge. */
  readonly padding: number;
  readonly right: number;
  /** The arrow: a triangle `half` px either side of its middle, whose middle is `x` px from the chip's left edge. */
  readonly arrow: { readonly half: number; readonly x: number };
  /** The ink on a chip in the accent or the text colour. */
  readonly ink: PlateInk;
}
