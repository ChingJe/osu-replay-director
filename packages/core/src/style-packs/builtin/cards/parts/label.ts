/**
 * The labels of a card: a short text on a plate of its own, the small ones (a country code,
 * "Score") and the large ones (pp, FAILED). In Arc the plate is a parallelogram that leans by a
 * share of the text's size. It is the text's own plate (which the renderer sizes to the text as
 * drawn) with a slant, drawn as one shape: a rectangle with two triangles at its ends leaves a
 * light or dark seam where the antialiased edges meet at a fractional position.
 */

import type { StyleNode } from '../../../types.ts';
import { inkRect } from '../../paper-draw.ts';
import { CLEAR, onChip } from '../../shared.ts';
import { cornerBrackets } from '../../bracket-draw.ts';
import { CUT_COLOURS, cutChip, cutEdge } from '../../cut-draw.ts';
import { gemInk, huggingGem } from '../../gem-draw.ts';
import { RULE_COLOUR, num } from '../expr.ts';
import { cardText, strut, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

type LabelBrackets = Extract<PartContext['tokens']['label'], { kind: 'bracket' }>['small'];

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
  /** A side note: in the looks whose labels are drawn in the accent it is not. */
  readonly quiet?: boolean;
  /** In place of what a look that draws brackets gives its small labels. */
  readonly brackets?: LabelBrackets;
  /** A plate of paper's second ink: `fill`, `off` px right and down of the plate (a block plate only). */
  readonly printedInk?: { readonly fill: string; readonly off: number };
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
  options: {
    colour: string;
    plate?: boolean;
    id?: string;
    value?: string;
    /** The plate leans by this much, px, and reaches as far past the text either side. */
    slant?: number;
  },
): StyleNode {
  const { size } = spec;
  return cardText(context, {
    id: options.id ?? `${spec.id}-text`,
    text: `{${options.value ?? spec.value}}`,
    x: 0,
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
      ...(options.plate === true ? { plate: platedBy(spec.fill, height, options.slant ?? 0) } : {}),
    },
  });
}

/** The plate of a label's text: as high as the label, and a parallelogram when it leans. */
function platedBy(fill: string, height: number, slant: number): Record<string, unknown> {
  return {
    fill,
    radius: 0,
    padding: [slant, 0],
    height,
    ...(slant > 0 ? { slant } : {}),
  };
}

/** The invisible copy of the final text that gives a counting label the width it will have. */
function sizerNodes(context: PartContext, spec: LabelSpec, height: number): StyleNode[] {
  return spec.sizer === undefined
    ? []
    : [
        labelText(context, spec, height, {
          colour: CLEAR,
          id: `${spec.id}-sizer`,
          value: spec.sizer,
        }),
      ];
}

/**
 * How far the plate of a label with cut corners reaches beyond its text, and how deep its corners are
 * cut, as shares of the text's size (a large label has less of both).
 */
const CUT_SIDE = 0.5;
const CUT_SIDE_BIG = 0.3;
const CUT_CORNER = 0.4;
const CUT_CORNER_BIG = 0.3;

/**
 * How far a label's plate reaches beyond its text on each side, px: the label's width is the
 * text's plus twice this (for a text laid out beside it that has to know the room that is left).
 */
export function labelSide(
  context: PartContext,
  spec: Pick<LabelSpec, 'size' | 'big' | 'scoreTag' | 'brackets'>,
): number {
  const style = context.tokens.label;
  switch (style.kind) {
    case 'slanted':
      return Math.round(spec.size * style.slant);
    case 'square':
      return Math.round(spec.size * 0.6);
    case 'cut':
      // A large label (the pp) keeps the column's room for the line that follows it.
      return Math.round(spec.size * (spec.big === true ? CUT_SIDE_BIG : CUT_SIDE));
    case 'outline':
      return spec.scoreTag === true || spec.big === true ? 0 : Math.round(spec.size * 0.5);
    case 'bracket':
      return spec.scoreTag === true || spec.big === true ? 0 : (spec.brackets ?? style.small).pad;
    default:
      return unhandled('label', style);
  }
}

/** How far outside its stone the line of a gem label's setting runs, px. */
const GEM_SETTING_OUT = 4;

/**
 * A large label of a look of cut corners as a gem of its size: the stone is as wide as the flat
 * label, and its text stands where that one's does.
 */
export function gemLabel(context: PartContext, spec: LabelSpec): StyleNode {
  const { size } = spec;
  const height = Math.round(size * (spec.height ?? 1.4));
  const cut = Math.round(size * CUT_CORNER_BIG);
  const pad = Math.max(0, labelSide(context, spec) - cut) + 1;
  // The corner triangle of the flat label widens it to the left: kept as room with nothing in it.
  const air: StyleNode = { type: 'rect', id: `${spec.id}-air`, x: 1 - cut, width: 0, height: 0 };
  const gem = huggingGem(spec.id, {
    height,
    cap: cut,
    cut,
    out: GEM_SETTING_OUT,
    accent: spec.fill,
    pad,
    // The end, less the overlap, the padding and the room of the triangle.
    origin: cut - 1 + pad + cut - 1,
    body: [
      air,
      ...sizerNodes(context, spec, height),
      labelText(context, spec, height, { colour: gemInk(spec.fill) }),
    ],
    size: { bright: 36, top: 3, bottom: 4, left: 6, lower: 14, right: 7, dark: 20 },
  });
  return onChip({ ...gem, visible: `${spec.value} != null` });
}

/** A label as a group that hugs its plate, so that a row of them follows the widths they got. */
export function label(context: PartContext, spec: LabelSpec): StyleNode {
  const node = drawnLabel(context, spec);
  // Three of the looks fill a plate under the text. The tag of the surface colour is no chip.
  const { kind } = context.tokens.label;
  const plated = kind === 'slanted' || kind === 'square' || kind === 'cut';
  const ofSurface = spec.scoreTag !== true && /^(?:alpha\()?theme\.surfaceSolid\b/u.test(spec.fill);
  return plated && !ofSurface ? onChip(node) : node;
}

function drawnLabel(context: PartContext, spec: LabelSpec): StyleNode {
  const style = context.tokens.label;
  const { size } = spec;
  const height = Math.round(size * (spec.height ?? 1.4));
  const group = (children: StyleNode[], padding: number, right = padding): StyleNode => ({
    type: 'group',
    id: spec.id,
    visible: `${spec.value} != null`,
    hug: true,
    padding: [0, right, 0, padding],
    children,
  });
  switch (style.kind) {
    case 'slanted': {
      const slant = labelSide(context, spec);
      const shadow = spec.big === true ? style.bigShadow : 0;
      return group(
        [
          strut(`${spec.id}-strut`, 0, height),
          // The hard shadow of a large label: the same shape in black, moved down and right.
          ...(shadow > 0
            ? [
                {
                  ...cardText(context, {
                    id: `${spec.id}-shadow-plate`,
                    text: `{${spec.sizer ?? spec.value}}`,
                    x: 0,
                    y: num(height / 2),
                    valign: 'middle',
                    size,
                    weight: spec.weight,
                    colour: CLEAR,
                    font: spec.font ?? 'body',
                    flat: true,
                    extra: {
                      textEdge: 'cap',
                      plate: platedBy('#000000', height, slant),
                    },
                  }),
                  translate: [shadow, shadow],
                },
              ]
            : []),
          ...(spec.sizer === undefined
            ? []
            : [
                labelText(context, spec, height, {
                  colour: CLEAR,
                  plate: true,
                  slant,
                  id: `${spec.id}-sizer`,
                  value: spec.sizer,
                }),
              ]),
          labelText(context, spec, height, {
            colour: spec.ink,
            plate: spec.sizer === undefined,
            slant,
          }),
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
          ...(spec.printedInk === undefined
            ? []
            : [
                inkRect(
                  `${spec.id}-ink`,
                  { width: '100%', height: '100%' },
                  spec.printedInk.fill,
                  spec.printedInk.off,
                  {},
                  'translate',
                ),
              ]),
          { type: 'rect', id: `${spec.id}-plate`, width: '100%', height: '100%', fill: spec.fill },
          ...sizerNodes(context, spec, height),
          labelText(context, spec, height, { colour: spec.ink }),
        ],
        side,
      );
    }
    case 'cut': {
      // The tag is a raised plate; the others are the colour the part asks for, and a large label
      // has the accent in its upper left cut.
      const tag = spec.scoreTag === true;
      const cut = Math.round(size * (spec.big === true ? CUT_CORNER_BIG : CUT_CORNER));
      return cutChip(spec.id, {
        visible: `${spec.value} != null`,
        height,
        cut,
        pad: labelSide(context, spec),
        fill: tag ? CUT_COLOURS.raised : spec.fill,
        children: [
          ...sizerNodes(context, spec, height),
          labelText(context, spec, height, { colour: tag ? CUT_COLOURS.light : spec.ink }),
          ...(spec.big === true
            ? [cutEdge(`${spec.id}-edge`, { cut, colour: 'theme.text', x: 1 - cut })]
            : []),
        ],
      });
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
    case 'bracket': {
      if (spec.scoreTag === true || spec.big === true) {
        // The text in brackets: the room it has round it is padding the strut gives, and the text
        // stands off the left bracket by `pad[3]`.
        const tag = spec.scoreTag === true ? style.scoreTag : style.bigLabel;
        const [top, right, bottom, left] = tag.pad;
        // The text is centred in the height the brackets span, which the padding adds to.
        const textY = num(height / 2 + top);
        const colour = spec.scoreTag === true ? 'theme.accent' : spec.fill;
        return group(
          [
            strut(`${spec.id}-strut`, 0, height + top + bottom),
            ...sizerNodes(context, spec, height).map((node) => ({ ...node, x: left, y: textY })),
            { ...labelText(context, spec, height, { colour }), x: left, y: textY },
            ...cornerBrackets(`${spec.id}-br`, {
              arm: tag.arm,
              stroke: tag.stroke,
              ...(spec.big === true ? { colour: spec.fill } : {}),
            }),
          ],
          0,
          right,
        );
      }
      const { arm, stroke, pad, size, weight } = spec.brackets ?? style.small;
      const quiet = spec.quiet === true ? { colour: spec.ink } : {};
      return group(
        [
          strut(`${spec.id}-strut`, 0, height),
          ...cornerBrackets(`${spec.id}-frame`, { arm, stroke, height, ...quiet }),
          {
            ...labelText(context, spec, height, { colour: 'theme.accent', ...quiet }),
            x: pad,
            size,
            weight,
          },
        ],
        0,
        pad,
      );
    }
    default:
      return unhandled('label', style);
  }
}
