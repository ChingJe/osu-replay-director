/**
 * What the parts of a card share: the context they are written in, the text node of a card (the
 * theme's font of a role, the look's hard shadow) and the one place that rejects a token a part
 * has no drawing for.
 */

import type { StyleNode } from '../../../types.ts';
import { oneLine } from '../../shared.ts';
import { num } from '../expr.ts';
import type { Motions } from '../motion.ts';
import type { Tests } from '../tests.ts';
import type { CardTokens } from '../tokens.ts';

/**
 * What a part is written with: the look's tokens, and the entrances and the tests of whether
 * data is there, which the card collects as the variables of its pack.
 */
export interface PartContext {
  readonly tokens: CardTokens;
  readonly motions: Motions;
  readonly tests: Tests;
}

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
  /** No shadow: for text that stands on a plate of its own and the small text of a chart. */
  readonly flat?: boolean;
  /** A hard shadow of this text's own, in place of the look's. */
  readonly shadow?: { readonly x: number; readonly y: number; readonly alpha: number };
  readonly visible?: string;
  readonly extra?: Readonly<Record<string, unknown>>;
}

/** The weight of a text: a heavy one in the display or numbers font takes the look's own weight. */
function heavyWeight(context: PartContext, spec: CardTextSpec): number {
  const own =
    spec.font === 'display' || spec.font === 'numbers' ? context.tokens.weights[spec.font] : null;
  return own !== null && spec.weight >= 800 ? own : spec.weight;
}

/** The space between the lines of a title that wraps, as a share of its size. */
const TITLE_LINE_HEIGHT = 1.05;

/**
 * A little more than the lines at the floor measure, px: they measure the limit to within what a
 * float adds up to, and the last of the lines must not be the one that does not fit by that.
 */
const HEIGHT_SLACK = 0.5;

/** The `maxHeight` of a title of `size` px that may take `lines` lines at the least size `floor`. */
export function linesHeight(size: number, lines: number, floor: number): number {
  return Math.ceil(lines * TITLE_LINE_HEIGHT * size * floor) + HEIGHT_SLACK;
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
    colour: spec.colour,
    ...(spec.italic === true || (spec.font === 'display' && context.tokens.displayItalic)
      ? { italic: true }
      : {}),
    ...(spec.caption === true
      ? {
          uppercase: 'theme.uppercase',
          letterSpacing: `theme.letterSpacing * ${typeof spec.size === 'number' ? num(spec.size) : spec.size}`,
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
  return node;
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
