/** The plate the difficulty chart of the results card stands on: of paper, or a frame with cut corners. */

import type { StyleNode } from '../../../types.ts';
import { cutEdge, cutPlate } from '../../cut-draw.ts';
import { inkRect } from '../../paper-draw.ts';
import type { ChartPlate, PlatedChartTokens } from '../token-types.ts';

/**
 * The plate behind the chart's title, key and chart. On paper: the second ink's rectangle `off`
 * px right and down of it and the paper on top, named `<key>-ink` and `<key>-paper` after the
 * key's id. In a frame: a plate of the surface with two cut corners and an outline,
 * `<key>-frame`, and the accent in its upper left cut, `<key>-frame-edge`.
 */
export function chartPlate(
  chart: PlatedChartTokens,
  plate: ChartPlate,
  keyId: string,
): StyleNode[] {
  const place = { x: plate.x, y: plate.y, width: plate.width, height: plate.height };
  if (chart.kind === 'paper') {
    return [
      inkRect(`${keyId}-ink`, place, chart.secondInk, chart.off),
      { type: 'rect', id: `${keyId}-paper`, ...place, fill: 'theme.surfaceSolid' },
    ];
  }
  return [
    cutPlate(`${keyId}-frame`, { ...place, cut: chart.cut, fill: 'theme.surfaceSolid' }),
    cutEdge(`${keyId}-frame-edge`, { x: plate.x, y: plate.y, cut: chart.cut }),
  ];
}
