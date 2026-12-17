/**
 * A row of facts ("98.41% accuracy | 84,231 plays"): each a figure and a smaller label on one
 * baseline, set apart by thin lines. A fact whose data is missing is left out, and so is the
 * line that would have stood before it (or, for the first fact shown, none).
 */

import type { StyleNode } from '../../../types.ts';
import { ACCENT, RULE_COLOUR, anyOf, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext, PictureText } from './common.ts';

/** One piece of a fact: a text with its own size and colour, shown while `visible` holds. */
export interface FactPiece {
  /** A template (`{player.accuracy.text}`); no value in it leaves the whole fact out. */
  readonly text: string;
  readonly size: number;
  readonly weight: number;
  readonly colour: string;
  readonly onPicture?: PictureText;
  readonly font?: 'display' | 'body' | 'numbers';
  readonly opacity?: number;
  readonly visible?: string;
}

export interface Fact {
  readonly id: string;
  /** An expression that is true while the data of the fact is there. */
  readonly visible: string;
  readonly pieces: readonly FactPiece[];
}

export interface FactsSpec {
  readonly id: string;
  readonly width: number;
  /** The size of the figures: the height of the lines between them. */
  readonly size: number;
  readonly facts: readonly Fact[];
  /** The labels are drawn smaller, not wider, at a letter spacing wider than the look's own. */
  readonly fitsSpacing?: boolean;
  /**
   * A row wider than `width` (a wider font than the look was made for, a long value) is drawn
   * smaller as a whole, from its left end, instead of running past it.
   */
  readonly fitsWidth?: boolean;
  /** The facts fade in one after another from this timing. */
  readonly enter: Timing;
}

/** The space between a figure and its label. */
const BETWEEN_PIECES = 8;

/** The space either side of a separator, by the kind of separator. */
const AROUND: Readonly<Record<'rules' | 'square' | 'slash' | 'dots', number>> = {
  rules: 26,
  dots: 26,
  square: 22,
  slash: 18,
};

/** The row of facts of `spec`. */
export function facts(context: PartContext, spec: FactsSpec): StyleNode {
  const style = context.tokens.facts;

  const { size } = spec;
  const children: StyleNode[] = [];
  spec.facts.forEach((fact, at) => {
    const fade = context.motions.progress({
      delay: spec.enter.delay + at * (spec.enter.step ?? 0),
      duration: spec.enter.duration,
    });
    const earlier = spec.facts.slice(0, at).map((other) => other.visible);
    if (at > 0) {
      const visible = context.tests.use(`${fact.visible} and ${anyOf(earlier)}`);
      const id = `${spec.id}-line${at}`;
      if (style.kind === 'rules') {
        children.push({
          type: 'rect',
          id,
          visible,
          y: 2 - style.extra / 2,
          width: 1,
          height: size + style.extra,
          fill: RULE_COLOUR,
          opacity: fade,
        });
      } else if (style.kind === 'dots') {
        const side = context.tokens.bracket?.dots.side ?? 6;
        children.push({
          type: 'ellipse',
          id,
          visible,
          y: num(size / 2),
          width: side,
          height: side,
          fill: ACCENT,
          opacity: fade,
        });
      } else if (style.kind === 'square') {
        children.push({
          type: 'rect',
          id,
          visible,
          y: num(size / 2 - 4),
          width: 8,
          height: 8,
          fill: ACCENT,
          opacity: fade,
        });
      } else {
        children.push(
          cardText(context, {
            id,
            visible,
            text: '/',
            y: num(size),
            valign: 'baseline',
            size,
            weight: 900,
            colour: ACCENT,
            font: 'display',
            extra: { opacity: fade },
          }),
        );
      }
    }
    children.push({
      type: 'group',
      id: `${spec.id}-${fact.id}`,
      visible: context.tests.use(fact.visible),
      hug: true,
      layout: { direction: 'row', gap: BETWEEN_PIECES },
      opacity: fade,
      children: fact.pieces.map((piece, index) =>
        cardText(context, {
          id: `${spec.id}-${fact.id}-${index}`,
          text: piece.text,
          y: num(size),
          valign: 'baseline',
          size: piece.size,
          weight: piece.weight,
          colour: piece.colour,
          ...(piece.onPicture === undefined ? {} : { onPicture: piece.onPicture }),
          font: piece.font ?? 'body',
          // The figure has the look's shadow; what stands beside it has none.
          flat: index > 0,
          // A label is in the theme's capitals and letter spacing where it has them.
          ...(index > 0
            ? { caption: true, ...(spec.fitsSpacing === true ? { fitsSpacing: true } : {}) }
            : {}),
          ...(piece.visible === undefined ? {} : { visible: piece.visible }),
          ...(piece.opacity === undefined ? {} : { extra: { opacity: piece.opacity } }),
        }),
      ),
    });
  });
  return {
    type: 'group',
    id: spec.id,
    x: 0,
    y: 0,
    width: spec.width,
    height: Math.round(size * 1.3),
    ...(spec.fitsWidth === true ? { hug: true, fitWidth: spec.width, origin: [0, '50%'] } : {}),
    layout: { direction: 'row', gap: AROUND[style.kind] },
    children,
  };
}
