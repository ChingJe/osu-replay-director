/** The top row (stars, tempo, score, accuracy) of a bracket set: numbers in corner brackets. */

import type { StyleNode } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import { insetBy } from '../edge-draw.ts';
import { edgeRoom } from '../switched-edge.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { TopRowBracket } from './top-row-token-types.ts';

/** The middle line of the number: under the label, or in the middle of the box without it. */
function middle(tokens: SetTokens): string {
  return `var(--label) ? ${tokens.topRow.middle} : box.height / 2`;
}

/** The frame and the label over the number. */
function frame(
  tokens: SetTokens,
  shape: TopRowBracket,
  label: string,
  room: number | string = 0,
): StyleNode[] {
  return [
    brackets('frame', insetBy({ width: 'box.width', height: 'box.height', arm: shape.arm }, room)),
    setLabel(tokens, {
      id: 'label',
      text: label,
      visible: 'var(--label)',
      x: shape.labelX,
      y: shape.labelY,
      size: shape.labelSize,
    }),
  ];
}

/** A number that ends at the frame's inner right edge. */
function value(
  tokens: SetTokens,
  shape: TopRowBracket,
  spec: { readonly id: string; readonly text: string; readonly tabular?: boolean },
): StyleNode {
  return setText(tokens, {
    ...spec,
    x: `box.width - ${shape.pad}`,
    y: middle(tokens),
    align: 'right',
    size: tokens.topRow.size,
    weight: tokens.numberWeight,
    maxWidth: `box.width - ${2 * shape.pad}`,
    shrink: 'both',
  });
}

/** The stars: the rating in its frame. */
export function bracketStars(tokens: SetTokens, shape: TopRowBracket): StyleNode[] {
  return [
    ...frame(tokens, shape, 'Star'),
    value(tokens, shape, { id: 'value', text: '{stars.text}' }),
  ];
}

/** The tempo: the number in its frame. */
export function bracketBpm(tokens: SetTokens, shape: TopRowBracket, text: string): StyleNode[] {
  return [...frame(tokens, shape, 'BPM'), value(tokens, shape, { id: 'value', text })];
}

/** The score: the figure in its frame. */
export function bracketScore(tokens: SetTokens, shape: TopRowBracket, text: string): StyleNode[] {
  return [
    ...frame(tokens, shape, 'Score'),
    value(tokens, shape, { id: 'value', text, tabular: true }),
  ];
}

/** The accuracy and, after it, the grade in the accent, in a row that ends at the frame's inner right edge. */
export function bracketAccuracy(tokens: SetTokens, shape: TopRowBracket): StyleNode[] {
  const room = `length(grade ?? '') * ${shape.gradeLetter}`;
  const edge = edgeRoom(tokens.edges?.accuracy);
  const width = `box.width - ${2 * shape.pad} - 2 * ${edge}`;
  const y = middle(tokens);
  const number = (id: string, text: string, extra: Record<string, unknown>): StyleNode => ({
    ...setText(tokens, {
      id,
      text,
      y,
      align: 'right',
      size: tokens.topRow.size,
      weight: tokens.numberWeight,
      shrink: 'both',
      ...extra,
    }),
  });
  return [
    ...frame(tokens, shape, 'Acc', edge),
    {
      type: 'group',
      id: 'line',
      x: shape.pad,
      y: 0,
      width,
      height: 'box.height',
      layout: { direction: 'row', gap: shape.gradeGap, align: 'end' },
      children: [
        number('value', '{accuracy.text}%', {
          tabular: true,
          maxWidth: `${width} - (var(--grade) ? ${shape.gradeGap} + ${room} : 0)`,
        }),
        number('grade', '{grade}', {
          visible: 'var(--grade)',
          colour: 'theme.accent',
          maxWidth: room,
        }),
      ],
    },
  ];
}
