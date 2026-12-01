/**
 * The labels of a card: a short text on a plate of its own, the small ones (a country code,
 * "Score") and the large ones (pp, FAILED). In Arc the plate is a parallelogram that leans by a
 * share of the text's size. Its middle is the text's own plate (which the renderer sizes to the
 * text as drawn), and its two slanted ends are triangles placed against the edges of the group
 * that hugs it (shares of its box), so the shape is as wide as the text whatever the glyphs are.
 */

import type { StyleNode } from '../../../types.ts';
import { RULE_COLOUR, num } from '../expr.ts';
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
  /** A large label (pp, FAILED): in some looks it has a shadow or is a line under the text. */
  readonly big?: boolean;
  /** The "Score" tag: in the looks that have no plates it is a plain muted caption. */
  readonly scoreTag?: boolean;
}

/**
 * The text of a label, with its plate when it has one. A label is set in capitals (or digits), so
 * it is centred on its plate by the height of a capital letter and by its ink, not by the font's
 * own box (whose ascent and descent are those of the tallest and the deepest glyphs of the font).
 */
function labelText(
  context: PartContext,
  spec: LabelSpec,
  height: number,
  options: { colour: string; x?: number; plate?: boolean; id?: string; value?: string },
): StyleNode {
  const { size } = spec;
  return cardText(context, {
    id: options.id ?? `${spec.id}-text`,
    text: `{${options.value ?? spec.value}}`,
    x: options.x ?? 0,
    y: num(height / 2),
    valign: 'middle',
    size,
    weight: spec.weight,
    colour: options.colour,
    font: spec.font ?? 'body',
    flat: spec.shadow !== true,
    ...(spec.caption === true ? { caption: true } : {}),
    extra: {
      textEdge: 'cap',
      ...(options.plate === true
        ? { plate: { fill: spec.fill, radius: 0, padding: [0, 0], height } }
        : {}),
    },
  });
}

/** The invisible copy of the final text that gives a counting label the width it will have. */
function sizerNodes(context: PartContext, spec: LabelSpec, height: number): StyleNode[] {
  return spec.sizer === undefined
    ? []
    : [
        labelText(context, spec, height, {
          colour: 'alpha(#000000, 0)',
          id: `${spec.id}-sizer`,
          value: spec.sizer,
        }),
      ];
}

/**
 * How far a label's plate reaches beyond its text on each side, px: the label's width is the
 * text's plus twice this (for a text laid out beside it that has to know the room that is left).
 */
export function labelSide(
  context: PartContext,
  spec: Pick<LabelSpec, 'size' | 'big' | 'scoreTag'>,
): number {
  const style = context.tokens.label;
  switch (style.kind) {
    case 'slanted':
      return Math.round(spec.size * style.slant);
    case 'square':
      return Math.round(spec.size * 0.6);
    case 'outline':
      return spec.scoreTag === true || spec.big === true ? 0 : Math.round(spec.size * 0.5);
    default:
      return unhandled('label', style.kind);
  }
}

/** A label as a group that hugs its plate, so that a row of them follows the widths they got. */
export function label(context: PartContext, spec: LabelSpec): StyleNode {
  const style = context.tokens.label;
  const { size } = spec;
  const height = Math.round(size * (spec.height ?? 1.4));
  const group = (children: StyleNode[], padding: number): StyleNode => ({
    type: 'group',
    id: spec.id,
    visible: `${spec.value} != null`,
    hug: true,
    padding: [0, padding, 0, padding],
    children,
  });
  switch (style.kind) {
    case 'slanted': {
      const slant = labelSide(context, spec);
      const shadow = spec.big === true ? style.bigShadow : 0;
      const ends = (id: string, fill: string, move: Record<string, unknown>): StyleNode[] => [
        {
          type: 'polygon',
          id: `${spec.id}-left${id}`,
          x: '0%',
          points: [
            [slant, 0],
            [slant, height],
            [0, height],
          ],
          fill,
          ...move,
        },
        {
          type: 'polygon',
          id: `${spec.id}-right${id}`,
          x: '100%',
          points: [
            [num(-slant), 0],
            [0, 0],
            [num(-slant), height],
          ],
          fill,
          ...move,
        },
      ];
      return group(
        [
          strut(`${spec.id}-strut`, 0, height),
          // The hard shadow of a large label: the same shape in black, moved down and right.
          ...(shadow > 0
            ? [
                ...ends('-shadow', '#000000', { translate: [shadow, shadow] }),
                {
                  ...cardText(context, {
                    id: `${spec.id}-shadow-plate`,
                    text: `{${spec.sizer ?? spec.value}}`,
                    x: 0,
                    y: num(height / 2),
                    valign: 'middle',
                    size,
                    weight: spec.weight,
                    colour: 'alpha(#000000, 0)',
                    font: spec.font ?? 'body',
                    flat: true,
                    extra: {
                      textEdge: 'cap',
                      plate: { fill: '#000000', radius: 0, padding: [0, 0], height },
                    },
                  }),
                  translate: [shadow, shadow],
                },
              ]
            : []),
          ...ends('', spec.fill, {}),
          ...(spec.sizer === undefined
            ? []
            : [
                labelText(context, spec, height, {
                  colour: 'alpha(#000000, 0)',
                  plate: true,
                  id: `${spec.id}-sizer`,
                  value: spec.sizer,
                }),
              ]),
          labelText(context, spec, height, { colour: spec.ink, plate: spec.sizer === undefined }),
        ],
        slant,
      );
    }
    case 'square': {
      // A plain block as high and wide as the text, with room either side.
      const side = labelSide(context, spec);
      return group(
        [
          strut(`${spec.id}-strut`, 0, height),
          { type: 'rect', id: `${spec.id}-plate`, width: '100%', height: '100%', fill: spec.fill },
          ...sizerNodes(context, spec, height),
          labelText(context, spec, height, { colour: spec.ink }),
        ],
        side,
      );
    }
    case 'outline': {
      if (spec.scoreTag === true) {
        return group(
          [
            strut(`${spec.id}-strut`, 0, height),
            labelText(context, spec, height, { colour: 'theme.muted' }),
          ],
          0,
        );
      }
      const side = labelSide(context, spec);
      if (spec.big === true) {
        // A line under the text, in the label's colour, which is also the text's.
        return group(
          [
            strut(`${spec.id}-strut`, 0, height),
            ...sizerNodes(context, spec, height),
            labelText(context, spec, height, { colour: spec.fill }),
            {
              type: 'rect',
              id: `${spec.id}-line`,
              y: '100%',
              width: '100%',
              height: 3,
              fill: spec.fill,
            },
          ],
          0,
        );
      }
      return group(
        [
          strut(`${spec.id}-strut`, 0, height),
          {
            type: 'rect',
            id: `${spec.id}-outline`,
            width: '100%',
            height: '100%',
            stroke: { width: 1, colour: RULE_COLOUR, align: 'inside' },
          },
          labelText(context, spec, height, { colour: 'theme.text' }),
        ],
        side,
      );
    }
    default:
      return unhandled('label', style.kind);
  }
}
