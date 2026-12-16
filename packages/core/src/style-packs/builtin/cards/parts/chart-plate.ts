/** The plate of paper the difficulty chart of the results card stands on (a look on paper only). */

import type { StyleNode } from '../../../types.ts';
import type { ChartPlate } from '../card-paper-tokens.ts';
import type { PartContext } from './common.ts';

/**
 * The plate behind the chart's title, key and chart: the second ink's rectangle `off` px right and
 * down of it and the paper on top, named `<key>-ink` and `<key>-paper` after the key's id. Looks
 * without paper have no plate.
 */
export function chartPlate(context: PartContext, plate: ChartPlate, keyId: string): StyleNode[] {
  const { paper } = context.tokens;
  if (paper === undefined) return [];
  const place = { x: plate.x, y: plate.y, width: plate.width, height: plate.height };
  return [
    {
      type: 'rect',
      id: `${keyId}-ink`,
      ...place,
      x: place.x + paper.results.chart.off,
      y: place.y + paper.results.chart.off,
      fill: paper.secondInk,
    },
    { type: 'rect', id: `${keyId}-paper`, ...place, fill: 'theme.surfaceSolid' },
  ];
}
