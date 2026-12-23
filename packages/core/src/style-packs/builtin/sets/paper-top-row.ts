/** The top row (stars, tempo, score, accuracy) of a paper set: numbers on paper plates. */

import type { StyleNode } from '../../types.ts';
import { starPoints } from '../shared.ts';
import { rounded } from '../paper-draw.ts';
import { paperLabel, paperNumber, paperPlate } from './paper.ts';
import type { SetTokens } from './token-types.ts';
import type { TopRowPaper } from './paper-token-types.ts';

/** The middle line of the numbers: the plate's, which is the box less the second ink's offset. */
function middle(shape: TopRowPaper): string {
  return `(box.height - ${shape.off}) / 2`;
}

/** The plate of an element of the row, `box.width` by `box.height` less the second ink's offset. */
function plate(shape: TopRowPaper, fill: string): StyleNode {
  return paperPlate(shape, 'plate', {
    width: `box.width - ${shape.off}`,
    height: `box.height - ${shape.off}`,
    fill,
    off: shape.off,
  });
}

/** The parts of a plate in a row, centred on the plate, `gap` apart. */
function line(shape: TopRowPaper, children: StyleNode[], gap: number): StyleNode {
  return {
    type: 'group',
    id: 'line',
    width: `box.width - ${shape.off}`,
    height: `box.height - ${shape.off}`,
    layout: { direction: 'row', gap, align: 'center' },
    children,
  };
}

/** A number of the row on the plate's middle line. */
function number(
  tokens: SetTokens,
  shape: TopRowPaper,
  spec: Omit<Parameters<typeof paperNumber>[1], 'y' | 'size'>,
): StyleNode {
  return paperNumber(tokens, { ...spec, y: middle(shape), size: tokens.topRow.size });
}

/** The stars: a star in the text colour on a plate in the accent. */
export function paperStars(tokens: SetTokens, shape: TopRowPaper): StyleNode[] {
  const { star } = shape;
  return [
    plate(shape, 'theme.accent'),
    line(
      shape,
      [
        {
          type: 'group',
          id: 'star-slot',
          width: star.slot,
          height: `box.height - ${shape.off}`,
          children: [
            {
              type: 'polygon',
              id: 'star',
              x: star.slot / 2,
              y: `${middle(shape)} + 0.5`,
              fill: 'theme.text',
              points: rounded(starPoints(star.radius)),
            },
          ],
        },
        number(tokens, shape, { id: 'value', text: '{stars.text}' }),
      ],
      star.gap,
    ),
  ];
}

/** The tempo with its unit, small and in the second ink, after it. */
export function paperBpm(tokens: SetTokens, shape: TopRowPaper, text: string): StyleNode[] {
  const { unit } = shape;
  return [
    plate(shape, 'theme.surface'),
    line(
      shape,
      [
        number(tokens, shape, { id: 'value', text }),
        paperLabel(tokens, unit.size, {
          id: 'unit',
          text: tokens.units.bpm,
          y: `${middle(shape)} + ${unit.drop}`,
          colour: shape.secondInk,
        }),
      ],
      unit.gap,
    ),
  ];
}

/** The score, centred on its plate. */
export function paperScore(
  tokens: SetTokens,
  shape: TopRowPaper,
  value: { readonly id: string; readonly text: string; readonly tabular: true },
): StyleNode[] {
  return [
    plate(shape, 'theme.surface'),
    number(tokens, shape, {
      ...value,
      x: `(box.width - ${shape.off}) / 2`,
      align: 'center',
      maxWidth: `box.width - ${shape.off} - 12`,
    }),
  ];
}

/**
 * The size of the accuracy: the one at which `100.00%` with `SS` fits the plate, so that it is the
 * same for the whole play. Two of the fonts are too wide for the size of the row.
 */
const accuracySize = (size: number): string =>
  `match(theme.numbersFont, 'inter', 19.3, 'newsreader', 20, ${size})`;

/** How much nearer to the number a grade of two letters stands, px. */
const WIDE_GRADE_SHIFT = 5;

/** The accuracy with the grade after it, printed twice: the second ink under the grade's accent. */
export function paperAccuracy(tokens: SetTokens, shape: TopRowPaper): StyleNode[] {
  const { secondInk } = shape;
  const gradeRoom = `length(grade ?? '') * ${shape.gradeWidth}`;
  const size = accuracySize(tokens.topRow.size);
  const shift = `(length(grade ?? '') > 1 ? ${WIDE_GRADE_SHIFT} : 0)`;
  const grade = (id: string, off: number, extra: Partial<StyleNode>): StyleNode => ({
    ...number(tokens, shape, { id, text: '{grade}', align: 'left', x: `${off} - ${shift}` }),
    size,
    ...extra,
  });
  return [
    plate(shape, 'theme.surface'),
    line(
      shape,
      [
        {
          ...number(tokens, shape, { id: 'value', text: '{accuracy.text}%', tabular: true }),
          size,
        },
        {
          type: 'group',
          id: 'grade-print',
          visible: 'var(--grade)',
          width: `${gradeRoom} - ${shift}`,
          height: `box.height - ${shape.off}`,
          children: [
            grade('under', shape.gradeOff, {
              colour: secondInk,
              y: `${middle(shape)} + ${shape.gradeOff}`,
            }),
            grade('over', 0, { colour: 'theme.accent', blend: 'multiply' }),
          ],
        },
      ],
      shape.gradeGap,
    ),
  ];
}
