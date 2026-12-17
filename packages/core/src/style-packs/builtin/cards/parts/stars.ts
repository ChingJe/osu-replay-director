/**
 * The star rating of a look without plates: the number in the text colour, so that it reads at
 * every star colour (the colours of the high ratings are dark), with a line under it in the
 * colour of the stars. The line is as wide as the final text (an invisible copy), so it does not
 * grow while the number counts up.
 */

import type { StyleNode } from '../../../types.ts';
import { CLEAR } from '../../shared.ts';
import { cornerBrackets } from '../../bracket-draw.ts';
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
  const width = 420;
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
