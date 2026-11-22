/**
 * The four counts of a play's judgements (300, 100, 50, Miss) as a row of cells, each in the
 * colour of its judgement with the name and the count on it. The counts run up while the cells
 * slide in, one after the other.
 */

import type { StyleNode } from '../../../types.ts';
import { inkOn, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

export interface JudgementCellsSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly gap: number;
  /** The cells slide in from this timing, a `step` apart. */
  readonly enter: Timing;
}

/** The colour of the judgement of an item of `play.judgements`. */
const KIND_COLOUR =
  "match(item.kind, 'great', theme.judgement.great, 'ok', theme.judgement.ok, 'meh', theme.judgement.meh, theme.judgement.miss)";

/** The row of cells of `spec`. */
export function judgementCells(context: PartContext, spec: JudgementCellsSpec): StyleNode {
  const style = context.tokens.judgements;
  switch (style.kind) {
    case 'slanted': {
      const cells = 4;
      const cell = (spec.width - spec.gap * (cells - 1)) / cells;
      const { height } = spec;
      const slant = style.slant;
      const enter = { ...spec.enter, items: cells };
      const motion = context.motions.from(30, 0, enter);
      const progress = context.motions.progress({ ...enter, duration: 320 + 320 });
      return {
        type: 'repeat',
        id: spec.id,
        each: 'play.judgements',
        max: cells,
        x: 0,
        y: 0,
        width: spec.width,
        height,
        layout: { direction: 'row', gap: spec.gap },
        item: {
          type: 'group',
          id: `${spec.id}-cell`,
          width: cell,
          height,
          ...motion,
          children: [
            {
              type: 'polygon',
              id: `${spec.id}-plate`,
              points: [
                [slant, 0],
                [num(cell), 0],
                [num(cell - slant), height],
                [0, height],
              ],
              fill: KIND_COLOUR,
            },
            cardText(context, {
              id: `${spec.id}-name`,
              text: '{item.name}',
              x: 22,
              y: 6,
              size: 18,
              weight: 800,
              colour: inkOn(KIND_COLOUR),
              flat: true,
            }),
            cardText(context, {
              id: `${spec.id}-count`,
              text: `{countUp(item.text, ${progress})}`,
              x: num(cell - 20),
              y: 32,
              align: 'right',
              size: 36,
              weight: 900,
              colour: inkOn(KIND_COLOUR),
              font: 'numbers',
              flat: true,
            }),
          ],
        },
      };
    }
    default:
      return unhandled('judgements', style.kind);
  }
}
