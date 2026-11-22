/**
 * A row of facts ("98.41% accuracy | 84,231 plays"): each a figure and a smaller label on one
 * baseline, set apart by thin lines. A fact whose data is missing is left out, and so is the
 * line that would have stood before it (or, for the first fact shown, none).
 */

import type { StyleNode } from '../../../types.ts';
import { RULE_COLOUR, anyOf, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

/** One piece of a fact: a text with its own size and colour, shown while `visible` holds. */
export interface FactPiece {
  /** A template (`{player.accuracy.text}`); no value in it leaves the whole fact out. */
  readonly text: string;
  readonly size: number;
  readonly weight: number;
  readonly colour: string;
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
  /** The facts fade in one after another from this timing. */
  readonly enter: Timing;
}

/** The space either side of a line between two facts, and between a figure and its label. */
const AROUND_LINE = 26;
const BETWEEN_PIECES = 8;

/** The row of facts of `spec`. */
export function facts(context: PartContext, spec: FactsSpec): StyleNode {
  const style = context.tokens.facts;
  switch (style.kind) {
    case 'rules': {
      const { size } = spec;
      const children: StyleNode[] = [];
      spec.facts.forEach((fact, at) => {
        const motion = context.motions.from(0, 0, {
          delay: spec.enter.delay + at * (spec.enter.step ?? 0),
          duration: spec.enter.duration,
        });
        const earlier = spec.facts.slice(0, at).map((other) => other.visible);
        if (at > 0) {
          children.push({
            type: 'rect',
            id: `${spec.id}-line${at}`,
            visible: context.tests.use(`${fact.visible} and ${anyOf(earlier)}`),
            y: 2,
            width: 1,
            height: size,
            fill: RULE_COLOUR,
            opacity: motion.opacity,
          });
        }
        children.push({
          type: 'group',
          id: `${spec.id}-${fact.id}`,
          visible: context.tests.use(fact.visible),
          hug: true,
          layout: { direction: 'row', gap: BETWEEN_PIECES },
          opacity: motion.opacity,
          children: fact.pieces.map((piece, index) =>
            cardText(context, {
              id: `${spec.id}-${fact.id}-${index}`,
              text: piece.text,
              y: num(size),
              valign: 'baseline',
              size: piece.size,
              weight: piece.weight,
              colour: piece.colour,
              font: piece.font ?? 'body',
              // The figure has the look's shadow; what stands beside it has none.
              flat: index > 0,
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
        layout: { direction: 'row', gap: AROUND_LINE },
        children,
      };
    }
    default:
      return unhandled('facts', style.kind);
  }
}
