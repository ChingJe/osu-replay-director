/** What the chips of the rank chase (`rank-chase.ts`) have in common, whatever a set draws them as. */

import type { StyleNode } from '../../types.ts';
import { CLEAR } from '../shared.ts';
import type { ChaseSizes } from './chase-token-types.ts';

/** The row's value in the order the board is ranked by. */
export const ROW_VALUE = '(var(--chaseByPp) ? item.pp : item.score)';

/** Which neighbour of the play's row a chip speaks of, and what its nodes are called. */
export interface Side {
  /** An expression: true where the neighbour is above the play's row, so the chip says how far the play is behind it. */
  readonly above: string;
  /** Added to the ids of the chip's nodes (an id is used by one node only). */
  readonly suffix: string;
}

/** The chip of a row of the window, above or below the play's row as the row's slot says. */
export const OF_ROW: Side = { above: 'item.slot < follow.liveSlot', suffix: '' };

/** The chip of the entry just below the play's row, drawn under the window. */
export const OF_ENTRY_BELOW: Side = { above: 'false', suffix: '-below' };

/** More than the widest chip, so that what is in it is never squeezed. */
const CHIP_ROOM = 200;

/** The gap in one of the neighbour's values, never below 0 (a tie does not overtake). */
function gapIn(side: Side, value: string): string {
  return `max(0, (${side.above} ? 1 : -1) * (${value} - var(--chaseYou)))`;
}

/** The gap is near: less than the `Near level` share of the play's own value. */
export function nearOf(side: Side): string {
  return `${gapIn(side, ROW_VALUE)} < var(--chaseYou) * var(--near) / 100`;
}

/**
 * The gap as a chip writes it: pp with one decimal below 10 and with its thousands from there, a
 * score with its thousands below ten million and from there short as the rows write a score
 * (`12.3M`, `215M`, `1.05B`), so that no chip is wider than 100 px. One expression for each way,
 * the others empty: one for all would be longer than an expression may be.
 */
function gapText(shape: ChaseSizes, side: Side): string {
  const pp = gapIn(side, 'item.pp');
  const score = gapIn(side, 'item.score');
  return [
    `{var(--chaseByPp) ? (${pp} < 9.95 ? fixed(${pp}, 1) : thousands(${pp})) + '${shape.ppUnit}' : ''}`,
    `{var(--chaseByPp) or ${score} >= 9999500 ? '' : thousands(${score})}`,
    `{var(--chaseByPp) or ${score} < 9999500 or ${score} >= 999500000 ? '' : fixed(${score} / 1000000, ${score} < 99950000 ? 1 : 0) + 'M'}`,
    `{var(--chaseByPp) or ${score} < 999500000 ? '' : fixed(${score} / 1000000000, 2) + 'B'}`,
  ].join('');
}

/** A chip's text, vertically centred on the chip's middle line; ending at `right` when it is given. */
export function chipText(
  shape: ChaseSizes,
  side: Side,
  spec: { readonly id: string; readonly right?: number; readonly colour: string },
): StyleNode {
  return {
    type: 'text',
    id: `${spec.id}${side.suffix}`,
    text: gapText(shape, side),
    ...(spec.right === undefined ? {} : { x: spec.right, align: 'right' }),
    y: 0,
    valign: 'middle',
    font: 'theme.numbers',
    size: shape.size,
    weight: `${nearOf(side)} ? ${shape.nearWeight} : ${shape.weight}`,
    colour: spec.colour,
    tabular: true,
  };
}

/**
 * The plate under a chip: the gap once more with no colour, which carries it, as nothing else is as
 * wide as the text. `padding` wider either side, with its right edge `right` px before the chip's.
 */
export function chipPlate(
  shape: ChaseSizes,
  side: Side,
  spec: {
    readonly id: string;
    readonly right: number;
    readonly padding: number;
    readonly plate: { readonly fill: string; readonly radius?: number; readonly slant?: number };
  },
): StyleNode {
  const text = chipText(shape, side, {
    id: spec.id,
    right: -(spec.right + spec.padding),
    colour: CLEAR,
  });
  return {
    ...text,
    y: 'var(--chipLift)',
    plate: { ...spec.plate, padding: [spec.padding, 0], height: 'var(--chipPlate)' },
  };
}

/** What stands on a chip, in a row that ends `right` px before the chip's right edge. */
export function chipContent(
  side: Side,
  spec: {
    readonly right: number;
    readonly gap: number;
    readonly children: StyleNode[];
    readonly room?: number;
  },
): StyleNode {
  const room = spec.room ?? CHIP_ROOM;
  return {
    type: 'group',
    id: `chip-content${side.suffix}`,
    x: -spec.right - room,
    y: 'var(--chipLift)',
    width: room,
    layout: { direction: 'row', align: 'end', gap: spec.gap },
    children: spec.children,
  };
}

/**
 * The arrow of a chip: up for the row above, down for the row below; one shape, its points turned
 * over. `half` px either side of its middle and `ratio` as high as it is wide.
 */
export function arrow(
  side: Side,
  spec: {
    readonly half: number;
    readonly ratio: number;
    readonly fill?: string;
    readonly stroke?: StyleNode['stroke'];
    /** Only the two sides that meet in the tip. */
    readonly open?: true;
  },
): StyleNode {
  const { half } = spec;
  const rise = half * spec.ratio;
  // The base's side and the tip's: below and above the middle for the row above, the other way for the one below.
  const base = `(${side.above} ? ${rise} : ${-rise})`;
  const tip = `(${side.above} ? ${-rise} : ${rise})`;
  return {
    type: 'group',
    id: `chip-arrow${side.suffix}`,
    y: 0,
    width: 2 * half,
    children: [
      {
        type: 'polygon',
        id: `chip-arrow-shape${side.suffix}`,
        x: half,
        ...(spec.fill === undefined ? {} : { fill: spec.fill }),
        ...(spec.stroke === undefined ? {} : { stroke: spec.stroke }),
        ...(spec.open === true ? { close: 'none' } : {}),
        points:
          spec.open === true
            ? [
                [-half, base],
                [0, tip],
                [half, base],
              ]
            : [
                [-half, base],
                [half, base],
                [0, tip],
              ],
      },
    ],
  };
}
