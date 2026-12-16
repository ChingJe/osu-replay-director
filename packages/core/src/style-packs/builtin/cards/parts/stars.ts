/**
 * The star rating of a look without plates: the number in the text colour, so that it reads at
 * every star colour (the colours of the high ratings are dark), with a line under it in the
 * colour of the stars. The line is as wide as the final text (an invisible copy), so it does not
 * grow while the number counts up.
 */

import type { StyleNode } from '../../../types.ts';
import { CLEAR } from '../../shared.ts';
import { cardText } from './common.ts';
import type { PartContext } from './common.ts';

export interface PlainStarsSpec {
  readonly id: string;
  /** The right edge of the number, and the top of its line of text. */
  readonly right: number;
  readonly y: number;
  readonly size: number;
  /** The text the number counts up to its final form from (a template with the count). */
  readonly counting: string;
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
