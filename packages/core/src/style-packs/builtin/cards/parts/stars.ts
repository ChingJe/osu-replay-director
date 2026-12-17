/**
 * The star rating of a look without plates: the number in the text colour, so that it reads at
 * every star colour (the colours of the high ratings are dark), with a line under it in the
 * colour of the stars. The line is as wide as the final text (an invisible copy), so it does not
 * grow while the number counts up. `cutStars` is the rating of a look with chips: the number and a
 * diamond on a plate in the colour of the stars with two cut corners.
 */

import type { StyleNode } from '../../../types.ts';
import { CLEAR } from '../../shared.ts';
import { cornerBrackets } from '../../bracket-draw.ts';
import { cutChip } from '../../cut-draw.ts';
import { cardText, strut } from './common.ts';
import type { PartContext } from './common.ts';
import type { BracketChip } from '../card-bracket-tokens.ts';

export interface PlainStarsSpec {
  readonly id: string;
  /** The right edge of the number, and the top of its line of text. */
  readonly right: number;
  readonly y: number;
  readonly size: number;
  /** The text the number counts up to its final form from (a template with the count). */
  readonly counting: string;
  /** The chip the number stands in, for a look that draws the rating as one. */
  readonly chip?: BracketChip;
}

/** The nodes of the rating: a row that ends at `right` with the number and its line. */
export function plainStars(context: PartContext, spec: PlainStarsSpec): StyleNode {
  const text = (id: string, template: string, colour: string): StyleNode =>
    cardText(context, {
      id: `${spec.id}-${id}`,
      text: template,
      size: spec.size,
      weight: 900,
      colour,
      font: 'numbers',
      flat: true,
    });
  const width = ROW_WIDTH;
  const chip = context.tokens.bracket === undefined ? undefined : spec.chip;
  if (chip !== undefined) {
    // A chip filled with a dark mix of the rating's colour, in brackets, round the number.
    const [top, right, bottom, left] = chip.pad;
    const inside = (node: StyleNode): StyleNode => ({ ...node, x: left, y: top, size: chip.size });
    return {
      type: 'group',
      id: `${spec.id}-row`,
      x: spec.right - width,
      y: spec.y,
      width,
      height: 0,
      layout: { direction: 'row', gap: 0, align: 'end' },
      children: [
        {
          type: 'group',
          id: spec.id,
          hug: true,
          padding: [0, right, 0, 0],
          children: [
            {
              type: 'rect',
              id: `${spec.id}-plate`,
              width: '100%',
              height: '100%',
              fill:
                chip.own?.fill ??
                `mix(beatmap.stars.colour, ${context.tokens.bracket?.dark ?? '#000000'}, ${chip.mix})`,
            },
            strut(`${spec.id}-strut`, 0, chip.content + top + bottom),
            inside(text('sizer', '★ {beatmap.stars.text}', CLEAR)),
            inside(text('number', spec.counting, chip.own?.ink ?? 'theme.text')),
            ...cornerBrackets(`${spec.id}-br`, {
              ...chip,
              ...(chip.own === undefined ? {} : { colour: chip.own.ink }),
            }),
          ],
        },
      ],
    };
  }
  return {
    type: 'group',
    id: `${spec.id}-row`,
    x: spec.right - width,
    y: spec.y,
    width,
    height: 0,
    layout: { direction: 'row', gap: 0, align: 'end' },
    children: [
      {
        type: 'group',
        id: spec.id,
        hug: true,
        children: [
          text('sizer', '★ {beatmap.stars.text}', CLEAR),
          text('number', spec.counting, 'theme.text'),
          {
            type: 'rect',
            id: `${spec.id}-line`,
            y: '100%',
            width: '100%',
            height: 3,
            fill: 'beatmap.stars.colour',
          },
        ],
      },
    ],
  };
}

/** The width of the row a rating is right-aligned in: wider than any rating. */
const ROW_WIDTH = 420;
/** How far the chip reaches either side of the diamond and the number, as a share of the number's size. */
const CHIP_PAD = 0.45;

export interface CutStarsSpec {
  readonly id: string;
  /** The right edge of the chip, and its top. */
  readonly right: number;
  readonly y: number;
  readonly size: number;
  /** The text the number counts up to its final form from (a template with the count). */
  readonly counting: string;
}

/** The share of the number's size the diamond is wide, and the room between them. */
const DIAMOND_SHARE = 0.62;
const DIAMOND_GAP = 0.3;
/** The chip is this much higher than the number. */
const CHIP_SHARE = 1.45;

/**
 * The rating on a chip in the colour of the stars with two cut corners, the number after a
 * diamond: a row that ends at `right` and a chip that hugs the diamond and the number, sized by
 * the final text so that it does not grow while the number counts up.
 */
export function cutStars(context: PartContext, spec: CutStarsSpec): StyleNode {
  const { cut } = context.tokens.starChip ?? { cut: 0 };
  const height = Math.round(spec.size * CHIP_SHARE);
  const side = Math.round(spec.size * DIAMOND_SHARE);
  const numberX = side + Math.round(spec.size * DIAMOND_GAP);
  const text = (id: string, template: string, colour: string): StyleNode =>
    cardText(context, {
      id: `${spec.id}-${id}`,
      text: template,
      x: numberX,
      y: height / 2,
      valign: 'middle',
      size: spec.size,
      weight: 900,
      colour,
      font: 'numbers',
      flat: true,
    });
  const width = ROW_WIDTH;
  return {
    type: 'group',
    id: `${spec.id}-row`,
    x: spec.right - width,
    y: spec.y,
    width,
    height: 0,
    layout: { direction: 'row', gap: 0, align: 'end' },
    children: [
      cutChip(spec.id, {
        height,
        cut,
        pad: Math.round(spec.size * CHIP_PAD),
        fill: 'beatmap.stars.colour',
        children: [
          {
            type: 'polygon',
            id: `${spec.id}-diamond`,
            y: height / 2,
            points: [
              [side / 2, -side / 2],
              [side, 0],
              [side / 2, side / 2],
              [0, 0],
            ],
            stroke: {
              width: Math.max(2, Math.round(spec.size / 14)),
              colour: 'beatmap.stars.textColour',
              join: 'miter',
            },
          },
          text('sizer', '{beatmap.stars.text}', CLEAR),
          text('number', spec.counting, 'beatmap.stars.textColour'),
        ],
      }),
    ],
  };
}
