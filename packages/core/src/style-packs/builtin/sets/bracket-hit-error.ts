/**
 * The pieces of the hit error module of a bracket set (`HitErrorBracket`): the header's unstable
 * rate and mean error, the mean's triangle and the cells of the count row, which has no dividers.
 * `hit-error.ts` places them where the other bars have their own.
 */

import type { StyleNode } from '../../types.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { HitErrorBracket } from './hit-error-token-types.ts';

const UR_TEXT = "{hitError.unstableRate == null ? '—' : fixed(hitError.unstableRate, 2)}";

/** The unstable rate's label and number, the label `ur.labelDrop` px below the number's line. */
export function bracketUrParts(
  tokens: SetTokens,
  shape: HitErrorBracket,
  id: string,
  y: number,
): StyleNode[] {
  return [
    setLabel(tokens, {
      id: `${id}-label`,
      text: 'UR',
      y: y + shape.ur.labelDrop,
      size: shape.ur.labelSize,
    }),
    setText(tokens, {
      id: `${id}-value`,
      text: UR_TEXT,
      y,
      size: shape.ur.valueSize,
      weight: tokens.numberWeight,
      tabular: true,
    }),
  ];
}

/** The mean error at the right of the panel's header, in the muted colour and the body font. */
export function bracketMean(tokens: SetTokens, shape: HitErrorBracket, x: number): StyleNode {
  return setText(tokens, {
    id: 'mean',
    visible: 'var(--average) and hitError.average != null',
    text: "{(hitError.average >= 0 ? '+' : '') + fixed(hitError.average, 1)} ms",
    x,
    y: tokens.hitError.headerY,
    align: 'right',
    font: 'theme.body',
    size: shape.meanSize,
    weight: tokens.labelWeight,
    colour: 'theme.muted',
  });
}

/** The mean's triangle above the bar. `at` is the expression of the mean's place along the bar. */
export function bracketMeanTick(shape: HitErrorBracket, at: string): StyleNode {
  const { width, height, lift, colour } = shape.mean;
  return {
    type: 'polygon',
    id: 'mean-tick',
    visible: 'var(--average) and hitError.average != null',
    x: `${at} - ${width / 2}`,
    y: `var(--barY) - ${lift}`,
    points: [
      [0, 0],
      [width, 0],
      [width / 2, height],
    ],
    fill: colour,
  };
}

/** The room between a long count and the next cell's name. */
const CELL_GAP = 1;

/** A count's name in its judgement's colour and its number, both shrunk evenly to fit the cell. */
export function bracketCountParts(
  tokens: SetTokens,
  shape: HitErrorBracket,
  spec: {
    readonly id: string;
    readonly label: string;
    readonly value: string;
    readonly colour: string;
    readonly labelRoom: string;
  },
): StyleNode[] {
  const { count } = shape;
  const y = tokens.hitError.countY;
  return [
    {
      ...setLabel(tokens, {
        id: `${spec.id}-label`,
        text: spec.label,
        y: y + count.labelDrop,
        size: count.labelSize,
        colour: spec.colour,
        maxWidth: spec.labelRoom,
        shrink: 'both',
      }),
      letterSpacing: `theme.letterSpacing * ${count.labelSize} * ${count.spacing}`,
    },
    setText(tokens, {
      id: `${spec.id}-value`,
      text: `{${spec.value}}`,
      y,
      size: count.valueSize,
      weight: tokens.numberWeight,
      tabular: true,
      maxWidth: `var(--cellWidth) - ${count.gap + CELL_GAP} - ${spec.labelRoom}`,
      shrink: 'both',
    }),
  ];
}
