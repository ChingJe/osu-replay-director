/** The plate the difficulty chart of the results card stands on: of paper, or a frame with cut corners. */

import type { StyleNode } from '../../../types.ts';
import { cutEdge, cutPlate } from '../../cut-draw.ts';
import { inkRect } from '../../paper-draw.ts';
import type { CardTokens, ChartLook } from '../token-types.ts';
import type { ChartPlate } from '../card-paper-tokens.ts';
import type { PartContext } from './common.ts';

/** What the difficulty chart of a look is placed by: its plate of paper or its frame; none for a look with neither. */
export function chartLook(tokens: CardTokens): ChartLook | undefined {
  return tokens.paper?.results.chart ?? tokens.chartFrame;
}

/**
 * The plate behind the chart's title, key and chart. On paper: the second ink's rectangle `off`
 * px right and down of it and the paper on top, named `<key>-ink` and `<key>-paper` after the
 * key's id. In a look with a frame: a plate of the surface with two cut corners and an outline,
 * `<key>-frame`, and the accent in its upper left cut, `<key>-frame-edge`. Other looks have no
 * plate.
 */
export function chartPlate(context: PartContext, plate: ChartPlate, keyId: string): StyleNode[] {
  const { paper, chartFrame } = context.tokens;
  const place = { x: plate.x, y: plate.y, width: plate.width, height: plate.height };
  if (paper !== undefined) {
    return [
      inkRect(`${keyId}-ink`, place, paper.secondInk, paper.results.chart.off),
      { type: 'rect', id: `${keyId}-paper`, ...place, fill: 'theme.surfaceSolid' },
    ];
  }
  if (chartFrame === undefined) return [];
  return [
    cutPlate(`${keyId}-frame`, { ...place, cut: chartFrame.cut, fill: 'theme.surfaceSolid' }),
    cutEdge(`${keyId}-frame-edge`, { x: plate.x, y: plate.y, cut: chartFrame.cut }),
  ];
}
