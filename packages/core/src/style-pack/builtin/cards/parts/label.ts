/**
 * The labels of a card: a short text on a plate of its own, the small ones (a country code,
 * "Score") and the large ones (pp, FAILED). In Arc the plate is a parallelogram that leans by a
 * share of the text's size. Its middle is the text's own plate (which the renderer sizes to the
 * text as drawn), and its two slanted ends are triangles placed against the edges of the group
 * that hugs it (shares of its box), so the shape is as wide as the text whatever the glyphs are.
 */

import type { StyleNode } from '../../../types.ts';
import { num } from '../expr.ts';
import { cardText, strut, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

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
  /**
   * An expression that gives the text the label will have when it is done, for a `value` that
   * counts up: the plate is sized by it (as an invisible copy of the text), so that it does not
   * grow with the number.
   */
  readonly sizer?: string;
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
      return {
        type: 'group',
        id: spec.id,
        visible: `${spec.value} != null`,
        hug: true,
        padding: [0, slant, 0, slant],
        children: [
          strut(`${spec.id}-strut`, 0, height),
          // The leaning left end, against the group's left edge.
          {
            type: 'polygon',
            id: `${spec.id}-left`,
            x: '0%',
            points: [
              [slant, 0],
              [slant, height],
              [0, height],
            ],
            fill: spec.fill,
          },
          // The leaning right end, against its right edge.
          {
            type: 'polygon',
            id: `${spec.id}-right`,
            x: '100%',
            points: [
              [num(-slant), 0],
              [0, 0],
              [num(-slant), height],
            ],
            fill: spec.fill,
          },
          ...(spec.sizer === undefined
            ? []
            : [
                cardText(context, {
                  id: `${spec.id}-sizer`,
                  text: `{${spec.sizer}}`,
                  x: 0,
                  y: num(height / 2),
                  valign: 'middle',
                  size,
                  weight: spec.weight,
                  colour: 'alpha(#000000, 0)',
                  font: spec.font ?? 'body',
                  flat: true,
                  ...(spec.caption === true ? { caption: true } : {}),
                  extra: { plate: { fill: spec.fill, radius: 0, padding: [0, 0], height } },
                }),
              ]),
          cardText(context, {
            id: `${spec.id}-text`,
            text: `{${spec.value}}`,
            x: 0,
            y: num(height / 2),
            valign: 'middle',
            size,
            weight: spec.weight,
            colour: spec.ink,
            font: spec.font ?? 'body',
            flat: spec.shadow !== true,
            ...(spec.caption === true ? { caption: true } : {}),
            ...(spec.sizer === undefined
              ? { extra: { plate: { fill: spec.fill, radius: 0, padding: [0, 0], height } } }
              : {}),
          }),
        ],
      };
    }
    default:
      return unhandled('label', style.kind);
  }
}
