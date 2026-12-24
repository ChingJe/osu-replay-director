/**
 * The four counts of a play's judgements (300, 100, 50, Miss) as a row of cells, each in the
 * colour of its judgement with the name and the count on it. The counts run up while the cells
 * slide in, one after the other.
 */

import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { inkRect } from '../../paper-draw.ts';
import { cornerBrackets } from '../../bracket-draw.ts';
import { cutPlate } from '../../cut-draw.ts';
import { RULE_COLOUR, fitSize, lengthOf, inkOn, num } from '../expr.ts';
import { lookFigures } from '../look-faces.ts';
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
export const KIND_COLOUR =
  "match(item.kind, 'great', theme.judgement.great, 'ok', theme.judgement.ok, 'meh', theme.judgement.meh, theme.judgement.miss)";

/** The texts of the four counts: a row of cells is drawn in the size of the longest of them. */
const COUNT_TEXTS = [
  'play.count300.text',
  'play.count100.text',
  'play.count50.text',
  'play.countMiss.text',
];

/** The space between two cells, by the look. */
const GAP = {
  slanted: 8,
  tile: 4,
  paperTile: 4,
  rules: 0,
  shadowed: 8,
  brackets: 0,
  cut: 4,
} as const;

/** The row of cells of `spec`. */
export function judgementCells(context: PartContext, spec: JudgementCellsSpec): StyleNode {
  const style = context.tokens.judgements;
  const figures = lookFigures(context.tokens);
  const longest = context.tests.use(`max(1, ${COUNT_TEXTS.map(lengthOf).join(', ')})`);
  const cells = 4;
  const gap = GAP[style.kind];
  const cell = (spec.width - gap * (cells - 1)) / cells;
  const { height } = spec;
  const slant = style.slant;
  const enter = { ...spec.enter, items: cells };
  const motion = context.motions.from(30, 0, enter);
  const progress = context.motions.progress({ ...enter, duration: 640 });
  // The slanted plates cut the corner the count stands in: at the top of the digits, where the
  // count starts, the edge has come in by about half its lean.
  const lean = style.kind === 'slanted' || style.kind === 'shadowed' ? slant : 0;
  const count = (
    x: number | string,
    y: number,
    size: number,
    colour: string,
    room: number,
    align: 'right' | 'left' = 'right',
  ): StyleNode =>
    cardText(context, {
      id: `${spec.id}-count`,
      text: `{countUp(item.text, ${progress})}`,
      x: typeof x === 'number' ? num(x) : x,
      y,
      align,
      // A play of many judgements has counts of more digits than the cell was drawn for; up to
      // three digits keep `size` where they fit the room.
      size: fitSize(size, room, { widths: figures, lengths: [longest], free: 3 }),
      weight: 900,
      colour,
      font: 'numbers',
      flat: style.kind === 'slanted' || style.kind === 'shadowed',
      // The size above is an estimate from the digits; this keeps the count in its cell, clear of
      // a slanted plate's edge, whatever its width turns out to be.
      extra: { maxWidth: room - lean / 2, shrink: 'both' },
    });
  const name = (
    x: number | string,
    y: number,
    size: number,
    colour: string,
    weight = 800,
  ): StyleNode =>
    cardText(context, {
      id: `${spec.id}-name`,
      text: '{item.name}',
      x,
      y,
      size,
      weight,
      colour,
      flat: true,
      ...(style.kind === 'tile' ||
      style.kind === 'paperTile' ||
      style.kind === 'rules' ||
      style.kind === 'brackets' ||
      style.kind === 'shadowed' ||
      style.kind === 'cut'
        ? { caption: true }
        : {}),
    });
  let children: StyleNode[];
  switch (style.kind) {
    case 'slanted':
      children = [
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
        onChip(name(22, 6, 18, inkOn(KIND_COLOUR))),
        onChip(count(cell - 20, 32, 36, inkOn(KIND_COLOUR), cell - 20 - 6)),
      ];
      break;
    case 'tile':
      children = [
        { type: 'rect', id: `${spec.id}-plate`, width: cell, height, fill: 'theme.surfaceSolid' },
        name(12, 6, 18, KIND_COLOUR),
        count(cell - 12, 32, 36, 'theme.text', cell - 12 - 6),
      ];
      break;
    case 'paperTile':
      // The tile has the second ink beside it and the name on a plate of the judgement's colour.
      children = [
        inkRect(`${spec.id}-ink`, { width: cell, height }, style.secondInk, style.off),
        { type: 'rect', id: `${spec.id}-plate`, width: cell, height, fill: 'theme.surfaceSolid' },
        {
          ...name(12, 6, 18, style.nameInk),
          plate: { fill: KIND_COLOUR, radius: 0, padding: [style.namePadding, 0] },
        },
        count(cell - 12, 32, 36, 'theme.text', cell - 12 - 6),
      ];
      break;
    case 'cut':
      children = [
        cutPlate(`${spec.id}-plate`, {
          width: cell,
          height,
          cut: 9,
          fill: 'theme.surfaceSolid',
        }),
        name(12, 6, 18, KIND_COLOUR),
        count(cell - 12, 32, 36, 'theme.text', cell - 12 - 6),
      ];
      break;
    case 'rules':
      children = [
        {
          type: 'rect',
          id: `${spec.id}-rule`,
          visible: 'index > 0',
          width: 1,
          height,
          fill: RULE_COLOUR,
        },
        // The cells after the first stand 16 px from their line.
        name('index > 0 ? 16 : 0', 0, 17, KIND_COLOUR, 500),
        count('index > 0 ? 16 : 0', 26, 46, 'theme.text', cell - 16 - 6, 'left'),
      ];
      break;
    case 'brackets': {
      const frame = style.counts;
      children = [
        name(frame.x, 0, 17, KIND_COLOUR, 500),
        // The count ends well before the cell's right bracket and the next cell's count.
        count(frame.x, 26, 46, 'theme.text', cell - frame.x - 16, 'left'),
        ...cornerBrackets(`${spec.id}-br`, frame),
      ];
      break;
    }
    case 'shadowed': {
      const shape = (shift: number): (number | string)[][] => [
        [slant + shift, shift],
        [num(cell + shift), shift],
        [num(cell - slant + shift), height + shift],
        [shift, height + shift],
      ];
      children = [
        { type: 'polygon', id: `${spec.id}-shadow`, points: shape(4), fill: '#000000' },
        { type: 'polygon', id: `${spec.id}-plate`, points: shape(0), fill: 'theme.surfaceSolid' },
        {
          type: 'polygon',
          id: `${spec.id}-top`,
          points: [
            [slant + 2, 0],
            [num(cell), 0],
            [num(cell - 1.5), 8],
            [slant, 8],
          ],
          fill: KIND_COLOUR,
        },
        name(22, 12, 17, KIND_COLOUR),
        count(cell - 18, 32, 36, 'theme.text', cell - 18 - 6),
      ];
      break;
    }
    default:
      return unhandled('judgements', style);
  }
  return {
    type: 'repeat',
    id: spec.id,
    each: 'play.judgements',
    max: cells,
    x: 0,
    y: 0,
    width: spec.width,
    height,
    layout: { direction: 'row', gap },
    item: {
      type: 'group',
      id: `${spec.id}-cell`,
      width: cell,
      height,
      ...motion,
      children,
    },
  };
}
