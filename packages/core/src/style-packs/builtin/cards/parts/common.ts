/**
 * What the parts of a card share: the context they are written in, the text node of a card (the
 * theme's font of a role, the look's hard shadow) and the one place that rejects a token a part
 * has no drawing for.
 */

import type { StyleNode } from '../../../types.ts';
import { bracketTag } from '../../bracket-draw.ts';
import { cutChip } from '../../cut-draw.ts';
import { textInk } from '../../paper-draw.ts';
import { fitSpacingIn, oneLine } from '../../shared.ts';
import { num } from '../expr.ts';
import type { Motions } from '../motion.ts';
import type { Tests } from '../tests.ts';
import type { CardBracket } from '../card-bracket-tokens.ts';
import type { CardTokens } from '../token-types.ts';

/**
 * What a part is written with: the look's tokens, and the entrances and the tests of whether
 * data is there, which the card collects as the variables of its pack.
 */
export interface PartContext {
  readonly tokens: CardTokens;
  readonly motions: Motions;
  readonly tests: Tests;
}

/**
 * How a text that stands straight on the picture is printed by a look on paper: in `ink` (the
 * inks of text on the picture, `CardPaper.picture`), and either `printed` with the second ink's
 * shadow beside it (`CardPaper.shadow`) or `plain`, in the ink alone. Other looks ignore it.
 */
export interface PictureText {
  readonly ink: 'ink' | 'muted';
  readonly printing: 'printed' | 'plain';
}

/** The `PictureText` of a row's own text and of its quieter one, for a row that has both. */
export interface PictureInks {
  readonly ink: PictureText;
  readonly muted: PictureText;
}

/** Texts on the picture printed with the second ink's shadow beside them (`PictureText.printing`). */
export const PRINTED = {
  ink: { ink: 'ink', printing: 'printed' },
  muted: { ink: 'muted', printing: 'printed' },
} as const satisfies PictureInks;

/** Texts on the picture printed in the ink alone, with no shadow beside them. */
export const PLAIN = {
  ink: { ink: 'ink', printing: 'plain' },
  muted: { ink: 'muted', printing: 'plain' },
} as const satisfies PictureInks;

/**
 * The size a caption plate is worked out for when its text's size is an expression, and the plate's
 * height as a share of the size.
 */
const CAPTION_SIZE = 20;
const CAPTION_PLATE_HEIGHT = 1.6;

/** A text of a card. Sizes are px of the 1920 × 1080 frame. */
export interface CardTextSpec {
  readonly id: string;
  /** The template of the text (`{expression}` groups). */
  readonly text: string;
  readonly x?: number | string;
  readonly y?: number | string;
  readonly width?: number | string;
  readonly align?: 'left' | 'center' | 'right';
  readonly valign?: 'top' | 'middle' | 'baseline' | 'bottom';
  readonly size: number | string;
  readonly weight: number;
  /** A colour expression (`theme.text`, `theme.muted`, `var(--accent)`…). */
  readonly colour: string;
  readonly font?: 'display' | 'body' | 'numbers';
  /** A label above a value: in the theme's letter spacing and capitals. */
  readonly caption?: boolean;
  /**
   * A caption that would run into its neighbour, a cut edge, a plate or a picture at a wider
   * letter spacing than the look was made for: it keeps the width it has at the look's own
   * spacing (`fitSpacing` of the look's tokens) and is drawn smaller as the spacing grows, instead
   * of wider. Only for a `caption`.
   */
  readonly fitsSpacing?: boolean;
  readonly italic?: boolean;
  /** Squeezed to fit this width (`shrink: x`); for a name, which is never cut. */
  readonly fit?: number | string;
  /**
   * Shrunk evenly to fit this width and, below the floor, cut and ended with an ellipsis: for a
   * title, a version, an artist.
   */
  readonly cut?: number | string;
  /**
   * A title that wraps (`width` is the width it breaks at): shrunk evenly, as little as keeps
   * its lines within `maxHeight` px at the least size `floor`, and broken into lines once one line
   * is not enough; what is still too long at that size ends with an ellipsis. See
   * {@link linesHeight}.
   */
  readonly wrapped?: { readonly floor: number; readonly maxHeight: number };
  /**
   * Shrunk evenly (in width and in height) to fit this width, with no floor and never cut: for a
   * name, which is only ever made smaller.
   */
  readonly evenFit?: number | string;
  /** The text stands straight on the picture, not on a plate. */
  readonly onPicture?: PictureText;
  /** No shadow: for text that stands on a plate of its own and the small text of a chart. */
  readonly flat?: boolean;
  /** A hard shadow of this text's own, in place of the look's. */
  readonly shadow?: { readonly x: number; readonly y: number; readonly alpha: number };
  readonly visible?: string;
  readonly extra?: Readonly<Record<string, unknown>>;
}

/** The weight of a text: a heavy one in the display or numbers font takes the look's own weight. */
function heavyWeight(context: PartContext, spec: CardTextSpec): number {
  const { flatWeights } = context.tokens;
  if (flatWeights !== undefined) return flatWeights[spec.font ?? 'body'];
  const own =
    spec.font === 'display' || spec.font === 'numbers' ? context.tokens.weights[spec.font] : null;
  return own !== null && spec.weight >= 800 ? own : spec.weight;
}

/** The space between the lines of a title that wraps, as a share of its size. */
const TITLE_LINE_HEIGHT = 1.05;

/**
 * How tall a font's box is at most, as a share of its size. The lines of a text are set a line
 * height apart (1.05) but the first line is as high as the font's box, which is taller than that
 * in every font the cards use; the limit leaves room for it.
 */
const FONT_BOX = 1.35;

/**
 * The `maxHeight` of a title of `size` px that may take `lines` lines at the least size `floor`:
 * the lines a line height apart, with the room the font's box takes over the first of them, and
 * a little more so that a float that adds up to just over it does not drop the last line.
 */
export function linesHeight(size: number, lines: number, floor: number): number {
  const lineHeights = (lines - 1) * TITLE_LINE_HEIGHT + FONT_BOX;
  return Math.ceil(lineHeights * size * floor) + 1;
}

/** The properties of a title that wraps (see `CardTextSpec.wrapped`). */
function wrappedTitle(wrapped: {
  readonly floor: number;
  readonly maxHeight: number;
}): Record<string, unknown> {
  return {
    wrap: true,
    shrink: 'both',
    minShrink: wrapped.floor,
    lineHeight: TITLE_LINE_HEIGHT,
    maxHeight: wrapped.maxHeight,
  };
}

/** The text of a card. */
export function cardText(context: PartContext, spec: CardTextSpec): StyleNode {
  const shadow = spec.flat === true ? null : (spec.shadow ?? context.tokens.textShadow);
  const { paper } = context.tokens;
  const picture =
    paper === undefined || spec.onPicture === undefined
      ? null
      : {
          colour: paper.picture[spec.onPicture.ink],
          shadow: spec.onPicture.printing === 'printed' ? paper.shadow : null,
        };
  if (spec.fitsSpacing === true && spec.caption !== true) {
    throw new RangeError(`The text ${spec.id} fits its letter spacing but is not a caption`);
  }
  const node: StyleNode = {
    type: 'text',
    id: spec.id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    text: spec.text,
    ...(spec.x === undefined ? {} : { x: spec.x }),
    ...(spec.y === undefined ? {} : { y: spec.y }),
    ...(spec.width === undefined ? {} : { width: spec.width }),
    ...(spec.align === undefined ? {} : { align: spec.align }),
    valign: spec.valign ?? 'top',
    font: `theme.${spec.font ?? 'body'}`,
    size: spec.size,
    weight: heavyWeight(context, spec),
    colour: picture === null ? spec.colour : picture.colour,
    ...(spec.italic === true || (spec.font === 'display' && context.tokens.displayItalic)
      ? { italic: true }
      : {}),
    ...(spec.caption === true
      ? {
          uppercase: 'theme.uppercase',
          letterSpacing: `theme.letterSpacing * ${typeof spec.size === 'number' ? num(spec.size) : spec.size}`,
          ...(spec.fitsSpacing === true
            ? { fitSpacing: fitSpacingIn(context.tokens.fitSpacing) }
            : {}),
        }
      : {}),
    ...(spec.fit === undefined ? {} : { maxWidth: spec.fit, shrink: 'x' }),
    ...(spec.cut === undefined ? {} : oneLine(spec.cut)),
    ...(spec.evenFit === undefined ? {} : { maxWidth: spec.evenFit, shrink: 'both' }),
    ...(spec.wrapped === undefined ? {} : wrappedTitle(spec.wrapped)),
    ...spec.extra,
  };
  if (shadow !== null) {
    node.shadow = {
      x: shadow.x,
      y: shadow.y,
      blur: 0,
      colour: `alpha(#000000, ${num(shadow.alpha)})`,
    };
    node.bleed = 4;
  }
  if (picture?.shadow != null) node.shadow = { ...picture.shadow };
  return node;
}

/**
 * A caption in a look with corner brackets: the text in a group that hugs it and carries its
 * place, the entrance and the visibility; the brackets are shapes of that group.
 */
function bracketedCaption(context: PartContext, spec: CardTextSpec): StyleNode {
  const size = typeof spec.size === 'number' ? spec.size : 20;
  return bracketTag(cardText(context, spec), context.tokens.bracket!.caption, size);
}

/**
 * A caption that is a tag in a look on paper: the text on a plate of the accent, `side` px of
 * plate either side of it and `height` high, with the second ink's copy of the plate slipped
 * beside it and drawn first. Other looks draw the caption as `spec` says.
 */
export function captionTag(context: PartContext, spec: CardTextSpec): StyleNode[] {
  const { paper, bracket, captionPlate } = context.tokens;
  if (bracket !== undefined) return [bracketedCaption(context, spec)];
  if (captionPlate !== undefined) {
    // A chip with two cut corners that hugs the text: the chip takes the place and visibility.
    const size = typeof spec.size === 'number' ? spec.size : CAPTION_SIZE;
    const height = Math.round(size * CAPTION_PLATE_HEIGHT);
    const { x, y, visible, ...text } = spec;
    return [
      cutChip(`${spec.id}-plate`, {
        height,
        cut: captionPlate.cut,
        pad: captionPlate.side,
        fill: captionPlate.fill,
        ...(visible === undefined ? {} : { visible }),
        ...(x === undefined ? {} : { x }),
        ...(y === undefined ? {} : { y }),
        children: [
          cardText(context, {
            ...text,
            y: height / 2,
            valign: 'middle',
            colour: captionPlate.ink,
            extra: { ...text.extra, textEdge: 'cap' },
          }),
        ],
      }),
    ];
  }
  if (paper === undefined) return [cardText(context, spec)];
  const { side, height, off } = paper.results.tag;
  const plate = { fill: 'theme.accent', radius: 0, padding: [side, 0], height };
  const text = cardText(context, {
    ...spec,
    x: ((spec.x as number | undefined) ?? 0) + side,
    y: ((spec.y as number | undefined) ?? 0) + height / 2,
    valign: 'middle',
    colour: 'theme.text',
    extra: { ...spec.extra, textEdge: 'cap', plate },
  });
  return [textInk(text, paper.secondInk, off, 'translate'), text];
}

/**
 * Where the baseline of a text of `size` px stands, measured from the top of the line it is
 * set in: the `y` of a text with `valign: 'baseline'` that sits where the same text set from
 * its top would. Texts of a row that shrink by different amounts share a baseline when each is
 * placed this way, where set from the top the smaller one would hang higher than its neighbour.
 */
export function baselineAt(context: PartContext, font: 'display' | 'body', size: number): number {
  return Math.round(size * context.tokens.ascents[font]);
}

/** A node that is nothing but a width and a height: a box a hugging group keeps open. */
export function strut(id: string, width: number | string, height: number | string): StyleNode {
  return { type: 'rect', id, x: 0, y: 0, width, height };
}

/** The error of a token a part has no drawing for (a look added without its part). */
export function unhandled(part: string, kind: never): never {
  throw new RangeError(`The ${part} part has no drawing for ${JSON.stringify(kind)}`);
}

/** The look's bracket tokens, for a part whose style draws brackets; a look without them is an error. */
export function bracketTokens(part: string, tokens: CardTokens): CardBracket {
  if (tokens.bracket === undefined) {
    throw new RangeError(`The ${part} part draws brackets and the look has no bracket tokens`);
  }
  return tokens.bracket;
}

/** The box a group of a card stands in: where it is and how large, px of the frame. */
export interface Place {
  readonly x: number | string;
  readonly y: number | string;
  readonly width?: number | string;
  readonly height?: number | string;
}

/** A group at `place` with `children`, entering by `motion` (properties of a node) and shown by `visible`. */
export function placed(
  id: string,
  place: Place,
  children: readonly StyleNode[],
  options: {
    motion?: Record<string, unknown>;
    visible?: string | null;
    extra?: Record<string, unknown>;
  } = {},
): StyleNode {
  return {
    type: 'group',
    id,
    ...(options.visible == null ? {} : { visible: options.visible }),
    x: place.x,
    y: place.y,
    width: place.width ?? 0,
    height: place.height ?? 0,
    ...options.motion,
    ...options.extra,
    children: [...children],
  };
}
