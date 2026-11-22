/**
 * The labels of a card: a short text on a plate of its own, the small ones (a country code,
 * "Score") and the large ones (pp, FAILED). In Arc the plate is a parallelogram. A polygon's
 * points are numbers, so the plate's width is worked out from the number of characters of the
 * text (an average glyph of the theme's fonts is 0.62 of the size wide) and the text is centred
 * in it: a few pixels more or less of margin is all a different glyph width changes.
 */

import type { StyleNode } from '../../../types.ts';
import { num } from '../expr.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

/** The width of an average glyph, as a share of the text's size. */
const GLYPH = 0.62;

export interface LabelSpec {
  readonly id: string;
  /** An expression that gives the text (quote a literal: `'Score'`); no value: no label. */
  readonly value: string;
  readonly size: number;
  readonly weight: number;
  /** Colour expressions of the plate and of the text on it. */
  readonly fill: string;
  readonly ink: string;
  readonly font?: 'display' | 'body' | 'numbers';
  /** The text's shadow falls on a plate that has none of its own. */
  readonly shadow?: boolean;
  /** A label above a value: in the theme's letter spacing and capitals. */
  readonly caption?: boolean;
  /** The plate is this much higher than the text's line (`size` × this). */
  readonly height?: number;
}

/** A label as a group that hugs its plate, so that a row of them follows the widths they got. */
export function label(context: PartContext, spec: LabelSpec): StyleNode {
  const style = context.tokens.label;
  switch (style.kind) {
    case 'slanted': {
      const { size } = spec;
      const slant = Math.round(size * style.slant);
      const height = Math.round(size * (spec.height ?? 1.4));
      const width = `length(${spec.value}) * ${num(size * GLYPH)} + ${num(slant * 2 + size * 0.3)}`;
      return {
        type: 'group',
        id: spec.id,
        visible: `${spec.value} != null`,
        hug: true,
        children: [
          {
            type: 'polygon',
            id: `${spec.id}-plate`,
            points: [
              [slant, 0],
              [width, 0],
              [`${width} - ${slant}`, height],
              [0, height],
            ],
            fill: spec.fill,
          },
          cardText(context, {
            id: `${spec.id}-text`,
            text: `{${spec.value}}`,
            x: `(${width}) / 2`,
            y: num(height / 2),
            align: 'center',
            valign: 'middle',
            size,
            weight: spec.weight,
            colour: spec.ink,
            font: spec.font ?? 'body',
            flat: spec.shadow !== true,
            ...(spec.caption === true ? { caption: true } : {}),
          }),
        ],
      };
    }
    default:
      return unhandled('label', style.kind);
  }
}
