/** The tokens of the rank chase (`rank-chase.ts`): the set's leaderboard with two chips at the play's row. */

import type { PlateInk } from './token-types.ts';

export interface ChaseTokens {
  readonly shape: ChaseShape;
}

/** How a set draws the chips, by `kind` as the set's leaderboard. */
export type ChaseShape =
  ChasePlain | ChaseBlocks | ChaseLines | ChaseSlabs | ChasePaper | ChaseBracket | ChaseCut;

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
   * How high what a chip keeps clear of in one row is, from the top of its first text to the
   * bottom of its last or of the mods' plate, px of a row at its full size: what the rows leave of
   * their height is the room a chip has.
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

/** Two square blocks side by side, flush with the box: one with the arrow, one with the gap. */
export interface ChaseBlocks extends ChaseSizes {
  readonly kind: 'blocks';
  /** The arrow's block and where the arrow starts in it. */
  readonly arrow: { readonly half: number; readonly x: number; readonly cell: number };
  /** The arrow's block below the play; above it is the accent. */
  readonly belowFill: string;
  /** The gap's block while it is far; near it is the text colour. */
  readonly farFill: string;
  /** The gap on the far block, which no theme changes. */
  readonly farInk: string;
  /** The ink on the text colour. */
  readonly ink: PlateInk;
  /** The room either side of the gap in its block. */
  readonly padding: number;
  /** How far under the chip's middle line both blocks are. */
  readonly drop: number;
}

/** A rule across the edge between the rows, an open arrow and the gap, with no plate. */
export interface ChaseLines extends ChaseSizes {
  readonly kind: 'lines';
  /** The gap ends `right` px before the box's right edge. */
  readonly right: number;
  readonly rule: {
    readonly width: number;
    readonly height: number;
    readonly colour: string;
    /** The room between the rule and the arrow. */
    readonly gap: number;
  };
  readonly arrow: { readonly half: number; readonly stroke: number };
  /** The room between the arrow and the gap. */
  readonly gap: number;
}

/** A leaning plate. */
export interface ChaseSlabs extends ChaseSizes {
  readonly kind: 'slabs';
  readonly lean: number;
  /** The plate while the gap is far; near it is the text colour. */
  readonly farFill: string;
  /** The gap and the lower arrow on the far plate, which no theme changes. */
  readonly farInk: string;
  /** The room either side of the gap that the plate is wider by; the gap ends `right` px before the box's right edge. */
  readonly padding: number;
  readonly right: number;
  readonly arrow: { readonly half: number };
  readonly gap: number;
  /** How far under the chip's middle line the gap is. */
  readonly drop: number;
  /** The ink on the text colour. */
  readonly ink: PlateInk;
}

/** A slip of paper with the second ink out at its lower right. */
export interface ChasePaper extends ChaseSizes {
  readonly kind: 'paper';
  readonly secondInk: string;
  /** How far the paper slips to the upper left, and the second ink to the lower right. */
  readonly off: number;
  readonly padding: number;
  readonly right: number;
  readonly arrow: { readonly half: number };
  readonly gap: number;
  readonly drop: number;
}

/** The arrow and the gap with a thin edge on the picture; near, a cell of the accent lights up behind them. */
export interface ChaseBracket extends ChaseSizes {
  readonly kind: 'bracket';
  readonly right: number;
  /** How far the cell reaches past the gap: to its right, and to its left, where the arrow stands. */
  readonly cell: { readonly right: number; readonly left: number };
  readonly arrow: { readonly half: number };
  readonly gap: number;
  /** How far above the chip's middle line the gap is: more while no cell is around it. */
  readonly rise: { readonly far: number; readonly near: number };
  /** The thin edge while the gap is far, and one of the two inks for the accent. */
  readonly edge: string;
}

/** A plate with its top left and bottom right corners cut. */
export interface ChaseCut extends ChaseSizes {
  readonly kind: 'cut';
  readonly cut: number;
  /** The part of the plate the arrow stands on and where the arrow starts in it. */
  readonly arrow: { readonly half: number; readonly x: number; readonly cell: number };
  /** The room either side of the gap that its part of the plate is wider by. */
  readonly padding: number;
  /** How far under the chip's middle line the plate is. */
  readonly drop: number;
  readonly far: {
    readonly fill: string;
    readonly ink: string;
    readonly aboveArrow: string;
    readonly belowArrow: string;
  };
  readonly near: { readonly fill: string; readonly ink: string };
}
