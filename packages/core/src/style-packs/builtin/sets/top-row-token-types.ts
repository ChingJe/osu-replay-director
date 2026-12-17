/**
 * The tokens of the top row (stars, bpm, score, accuracy): the numbers' size and the shapes they stand
 * in. Part of `SetTokens`.
 */

import type { TopRowPaper } from './paper-token-types.ts';

/** The numbers of the top row (stars, bpm, score, accuracy), in px of the 1920 by 1080 frame. */
export interface TopRowTokens {
  /** The size of the numbers, and the middle line they are centred on. */
  readonly size: number;
  readonly middle: number;
  readonly shape:
    TopRowPlain | TopRowBlocks | TopRowStacked | TopRowPaper | TopRowBracket | TopRowCut;
}

/** The star before the star rating: the centre's x and the radius; then where the number starts. */
export interface TopRowStar {
  readonly x: number;
  readonly radius: number;
  readonly numberX: number;
}

/**
 * Numbers that stand on nothing, the grade `gradeGap` after the accuracy, written in
 * `gradeColour` (a colour expression: the grade's own, or the accent).
 */
export interface TopRowPlain {
  readonly kind: 'plain';
  readonly star: TopRowStar;
  readonly gradeGap: number;
  readonly gradeColour: string;
}

/**
 * Each number on a block that fills its box (the stars in the accent, the accuracy in the text
 * colour with the grade on a block of its own `gradeGap` after it, the rest on the surface): the
 * accuracy's block is `accuracyWidth` wide and the grade is written in `gradeInk`.
 */
export interface TopRowBlocks {
  readonly kind: 'blocks';
  readonly star: TopRowStar;
  readonly gradeGap: number;
  readonly accuracyWidth: number;
  readonly gradeInk: string;
}

/**
 * Each number under a small label that names it, both centred in the box: the label's middle
 * line is `labelY`, and the grade after the accuracy is written `gradeWeight` heavy. A star, a
 * unit or a block would repeat what the label says, so there are none.
 */
export interface TopRowStacked {
  readonly kind: 'stacked';
  readonly labelY: number;
  readonly gradeWeight: number;
}

/**
 * Each number in a frame of corner brackets (`arm` px long arms), under a small label at
 * (`labelX`, `labelY`) that names it; the numbers end `pad` px from the box's right edge. The
 * grade after the accuracy stands `gradeGap` after it, in the accent, in a room of `gradeLetter`
 * px per letter.
 */
export interface TopRowBracket {
  readonly kind: 'bracket';
  readonly arm: number;
  readonly labelX: number;
  readonly labelY: number;
  readonly labelSize: number;
  readonly pad: number;
  readonly gradeGap: number;
  readonly gradeLetter: number;
}

/**
 * Each number on a plate with two cut corners (`cut` px), centred in the box in a row `gap` px
 * apart: the stars with a diamond `star` px wide in front, the tempo with its unit (`unit.size`
 * px, its middle line `unit.drop` px under the number's, `unit.gap` after it), the accuracy with
 * the grade after it in a room of `grade.letter` px per letter. A number is kept `pad` px from the
 * plate's sides.
 */
export interface TopRowCut {
  readonly kind: 'cut';
  readonly cut: number;
  readonly gap: number;
  readonly pad: number;
  readonly star: { readonly side: number; readonly y: number };
  readonly unit: {
    readonly size: number;
    readonly weight: number;
    readonly drop: number;
    readonly gap: number;
  };
  readonly grade: { readonly letter: number; readonly weight: number };
}
