/**
 * The big grade of the thumbnail styles of the sets: its letters (with the second ink's copy or
 * the brackets of a look that has them), or its block, and the right edge of what it takes.
 */

import type { StyleNode } from '../../types.ts';
import { gradeBrackets } from './thumbnail-bracket.ts';
import { gradeOnPaper } from './thumbnail-paper.ts';
import type { GradeBlock, SetLook } from './thumbnail-set-looks.ts';
import { setText } from './thumbnail-set-plates.ts';

/** Where the big grade's letters start. */
const GRADE_X = 60;
/** The width of the column the big grade has: from its left edge to the widest accuracy (100.00%) at its right. */
const GRADE_COLUMN = 250;
/** The width of two letters or more: narrower, so that they keep a gap to the accuracy (a letter has its own room in the column). */
const GRADE_COLUMN_PAIR = 226;

/** The width two letters or more are shrunk to (one letter has the whole `GRADE_COLUMN`). */
function pairColumn(look: SetLook): number {
  return look.grade.pairWidth ?? GRADE_COLUMN_PAIR;
}

/**
 * Where the grade's block is drawn, and how far its line reaches out of that box: the line of a
 * diamond is centred on its outline, and its mitred corners stand √2 times half its width past
 * the points.
 */
function plateBox(block: GradeBlock): {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly reach: number;
} {
  const { diamond } = block;
  if (diamond === undefined) return { ...block, reach: 0 };
  return {
    x: block.x + block.width / 2 - diamond.side / 2,
    y: block.y + block.height / 2 - diamond.side / 2,
    width: diamond.side,
    height: diamond.side,
    reach: (diamond.line / 2) * Math.SQRT2,
  };
}

/**
 * The right edge of what the big grade may take: the column of its letters (and the second ink's
 * copy of them, the brackets round them), or its block; and how far the block's line reaches
 * past that edge.
 */
export function gradeEnd(look: SetLook): { readonly edge: number; readonly reach: number } {
  const { block } = look.grade;
  if (block !== null) {
    const plate = plateBox(block);
    return { edge: plate.x + plate.width, reach: plate.reach };
  }
  const letters = GRADE_X + Math.max(GRADE_COLUMN, pairColumn(look));
  const frame = look.bracket.kind === 'none' ? 0 : look.bracket.grade.x + look.bracket.grade.width;
  const ink = look.paper.kind === 'none' ? 0 : look.paper.grade.off;
  return { edge: Math.max(letters + ink, frame), reach: 0 };
}

/** The big grade, on a block of its own in Block. */
export function grade(look: SetLook): StyleNode[] {
  const { block } = look.grade;
  const visible = 'token.grade != null';
  if (block === null) {
    const letters = setText({
      outline: look.outline,
      id: 'grade',
      role: 'numbers',
      visible,
      text: '{token.grade}',
      x: GRADE_X,
      y: 465,
      // Two letters may have a size of their own, the one that fills their column (see the look).
      size:
        look.grade.pairSize === null
          ? 330
          : `match(length(token.grade), 1, 330, ${look.grade.pairSize})`,
      weight: look.weight.big,
      colour: look.grade.colour,
      shadow: look.shadow,
      // A grade of two letters is shrunk to the column left of the accuracy, never under it.
      extra: {
        maxWidth: `match(length(token.grade), 1, ${GRADE_COLUMN}, ${pairColumn(look)})`,
        shrink: 'both',
      },
    });
    if (look.bracket.kind === 'bracket') return [letters, gradeBrackets(look.bracket)];
    return look.paper.kind === 'none' ? [letters] : gradeOnPaper(look.paper, letters);
  }
  const { diamond } = block;
  const plate = plateBox(block);
  return [
    diamond === undefined
      ? {
          type: 'rect',
          id: 'grade-plate',
          visible,
          x: plate.x,
          y: plate.y,
          width: plate.width,
          height: plate.height,
          fill: block.fill,
        }
      : {
          type: 'polygon',
          id: 'grade-plate',
          visible,
          x: plate.x,
          y: plate.y,
          points: [
            [plate.width / 2, 0],
            [plate.width, plate.height / 2],
            [plate.width / 2, plate.height],
            [0, plate.height / 2],
          ],
          fill: block.fill,
          stroke: { width: diamond.line, colour: diamond.colour, join: 'miter' },
        },
    setText({
      outline: look.outline,
      id: 'grade',
      role: 'numbers',
      visible,
      text: '{token.grade}',
      x: block.x + block.width / 2,
      y: block.y + block.height / 2,
      size: block.size,
      weight: look.weight.big,
      colour: look.grade.colour,
      align: 'center',
      // Two letters are shrunk to fit the block (with a margin), not drawn over its edges.
      extra: { maxWidth: block.width - 24, shrink: 'both' },
    }),
  ];
}
