/** The top row (stars, tempo, score, accuracy) of a cut set: numbers on plates with two cut corners. */

import type { StyleNode } from '../../types.ts';
import { cutEdge, cutPlate, diamondMark } from '../cut-draw.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { TopRowCut } from './top-row-token-types.ts';

/** The plate under a number, and the accent triangle in its cut corner when `edge`. */
function plate(shape: TopRowCut, edge: boolean): StyleNode[] {
  return [
    cutPlate('plate', {
      width: 'box.width',
      height: 'box.height',
      cut: shape.cut,
      fill: 'theme.surface',
    }),
    ...(edge ? [cutEdge('plate-edge', { cut: shape.cut })] : []),
  ];
}

/** The parts of a plate in a row, centred on the plate, `gap` apart. */
function line(children: StyleNode[], gap: number): StyleNode {
  return {
    type: 'group',
    id: 'line',
    width: 'box.width',
    height: 'box.height',
    layout: { direction: 'row', gap, align: 'center' },
    children,
  };
}

/** A number of the row on the middle line of the plate. */
function number(
  tokens: SetTokens,
  spec: Omit<Parameters<typeof setText>[1], 'y' | 'size' | 'weight' | 'shadow'>,
): StyleNode {
  return setText(tokens, {
    ...spec,
    y: tokens.topRow.middle,
    size: tokens.topRow.size,
    weight: tokens.numberWeight,
  });
}

/** The stars: a diamond in the accent and the rating, on a plate with the accent in its cut corner. */
export function cutStars(tokens: SetTokens, shape: TopRowCut): StyleNode[] {
  return [
    ...plate(shape, true),
    line(
      [
        {
          type: 'group',
          id: 'star-slot',
          width: shape.star.side,
          height: 'box.height',
          children: diamondMark('star', {
            side: shape.star.side,
            fill: 'theme.accent',
            ring: 'theme.surface',
            y: shape.star.y,
          }),
        },
        number(tokens, { id: 'value', text: '{stars.text}' }),
      ],
      shape.gap,
    ),
  ];
}

/** The tempo with its unit after it, small and in the muted colour. */
export function cutBpm(tokens: SetTokens, shape: TopRowCut, text: string): StyleNode[] {
  const { unit } = shape;
  return [
    ...plate(shape, false),
    line(
      [
        number(tokens, { id: 'value', text }),
        setLabel(tokens, {
          id: 'unit',
          // The token is written to follow a number in running text, with a space before it.
          text: tokens.units.bpm.trim(),
          y: tokens.topRow.middle + unit.drop,
          size: unit.size,
          weight: unit.weight,
        }),
      ],
      unit.gap,
    ),
  ];
}

/** The score, centred on its plate. */
export function cutScore(
  tokens: SetTokens,
  shape: TopRowCut,
  value: { readonly id: string; readonly text: string; readonly tabular: true },
): StyleNode[] {
  return [
    ...plate(shape, false),
    number(tokens, {
      ...value,
      x: 'box.width / 2',
      align: 'center',
      maxWidth: `box.width - ${shape.pad}`,
    }),
  ];
}

/** The accuracy with the grade after it, in the colour of the grade. */
export function cutAccuracy(tokens: SetTokens, shape: TopRowCut): StyleNode[] {
  const room = `length(grade ?? '') * ${shape.grade.letter}`;
  return [
    ...plate(shape, false),
    line(
      [
        number(tokens, {
          id: 'value',
          text: '{accuracy.text}%',
          tabular: true,
          maxWidth: `box.width - ${shape.pad} - (var(--grade) ? ${shape.gap} + ${room} : 0)`,
          shrink: 'both',
        }),
        {
          type: 'group',
          id: 'grade-slot',
          visible: 'var(--grade)',
          width: room,
          height: 'box.height',
          children: [
            {
              ...number(tokens, { id: 'grade', text: '{grade}', x: 0, colour: 'grade.colour' }),
              weight: shape.grade.weight,
            },
          ],
        },
      ],
      shape.gap,
    ),
  ];
}
