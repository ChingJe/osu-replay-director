/**
 * The text of a card, drawn the way the cards always drew theirs: in the theme's font of a role,
 * with a soft shadow when the theme gives text one (or none, for text that stands on a plate of
 * its own), a caption in the theme's letter spacing and capitals, and a line that is too long for
 * its box squeezed to fit it.
 */

import { GROW, colourExpression } from './card-expression.ts';
import type { StyleNode } from '../../types.ts';
import type { CardColour } from './card-spec.ts';

const ANCHOR = { left: 0, center: 0.5, right: 1 } as const;
const VALIGN_ANCHOR = { top: 0, middle: 0.5, bottom: 1 } as const;

export interface TextSpec {
  readonly id: string;
  /** The template of the text (`{expression}` groups). */
  readonly text: string;
  readonly x: number | string;
  readonly y: number | string;
  /** The box the text is aligned in; left out for a text that hangs from its point. */
  readonly width?: number | string;
  readonly height?: number | string;
  readonly align?: 'left' | 'center' | 'right';
  readonly valign?: 'top' | 'middle' | 'bottom';
  readonly size: number | string;
  readonly weight: number;
  readonly colour: CardColour | string;
  readonly font?: 'display' | 'body' | 'numbers';
  /** A label above a value: in the theme's letter spacing and capitals. */
  readonly caption?: boolean;
  /** Squeezed, in both directions, to fit this width. */
  readonly fit?: number | string;
  /** No shadow: for text on a plate of its own and the small text of a chart. */
  readonly flat?: boolean;
  readonly visible?: string;
  readonly extra?: Readonly<Record<string, unknown>>;
}

/**
 * A text node. The cards drew their text with PixiJS's anchor, which counts the distance of the
 * text's shadow in the text's size, so a shadowed text sat up to that distance above and left of
 * the place its box and alignment give it. The pack renderer adds that distance back (a shadow
 * never moves a text), so the node is moved by it again (`translate`, which does not change the
 * box the node takes up) to stay where the cards always had their text. A pack of its own does
 * not need this; dropping it here would move the text of the cards by up to 2 px.
 */
export function textNode(spec: TextSpec): StyleNode {
  const align = spec.align ?? 'left';
  const valign = spec.valign ?? 'top';
  const shadow = spec.flat !== true;
  const dx = ANCHOR[align];
  const dy = VALIGN_ANCHOR[valign];
  const colour = ['text', 'muted', 'accent', 'stars'].includes(spec.colour)
    ? colourExpression(spec.colour as CardColour)
    : spec.colour;
  const node: StyleNode = {
    type: 'text',
    id: spec.id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    text: spec.text,
    x: spec.x,
    y: spec.y,
    ...(spec.width === undefined ? {} : { width: spec.width }),
    ...(spec.height === undefined ? {} : { height: spec.height }),
    align,
    valign,
    font: `theme.${spec.font ?? 'body'}`,
    size: spec.size,
    weight: spec.weight,
    colour,
    ...(spec.caption === true
      ? {
          uppercase: 'theme.uppercase',
          letterSpacing: `theme.letterSpacing * ${spec.size}`,
        }
      : {}),
    ...(spec.fit === undefined ? {} : { maxWidth: spec.fit, shrink: 'both' }),
    ...spec.extra,
  };
  if (shadow) {
    node.shadow = { x: 0, y: `var(--${GROW})`, blur: 8, colour: 'alpha(#000000, theme.shadow)' };
    // The soft shadow reaches 12 px beyond the glyphs.
    node.bleed = 12;
    if (dx > 0 || dy > 0) {
      node.translate = [
        dx > 0 ? `-var(--${GROW}) * ${dx}` : 0,
        dy > 0 ? `-var(--${GROW}) * ${dy}` : 0,
      ];
    }
  }
  return node;
}
