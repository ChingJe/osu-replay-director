/** The hit error bar of a cut set: three nested hexagons and a diamond for the mean error. */

import type { StyleNode } from '../../types.ts';
import type { HitErrorHex } from './hit-error-token-types.ts';

/** The outline of a hexagon bar `width` wide (an expression) as high as the bar: its ends as deep as half of that. */
function hexagon(width: string): (number | string)[][] {
  const half = 'var(--barHeight) / 2';
  const tip = `min(${half}, (${width}) / 2)`;
  return [
    [0, half],
    [tip, 0],
    [`(${width}) - ${tip}`, 0],
    [width, half],
    [`(${width}) - ${tip}`, 'var(--barHeight)'],
    [tip, 'var(--barHeight)'],
  ];
}

/** The 50 window's band under the 100's under the 300's, each a hexagon. */
export function hexBands(): StyleNode[] {
  const half = 'var(--half)';
  const band = (id: string, x: string, width: string, fill: string): StyleNode => ({
    type: 'polygon',
    id,
    x,
    y: 'var(--barY)',
    points: hexagon(width),
    fill,
  });
  return [
    band('band-50', 'var(--x0)', 'var(--bw)', 'theme.judgement.meh'),
    band('band-100', `var(--x0) + ${half} - var(--w100)`, '2 * var(--w100)', 'theme.judgement.ok'),
    band(
      'band-300',
      `var(--x0) + ${half} - var(--w300)`,
      '2 * var(--w300)',
      'theme.judgement.great',
    ),
  ];
}

/** The mean error as a diamond on the middle of the bar at `at` (an expression for its x). */
export function hexMeanTick(bar: HitErrorHex, at: string, colour: string): StyleNode {
  const wide = bar.mean / 2;
  const high = (bar.mean * 1.2) / 2;
  return {
    type: 'polygon',
    id: 'mean-tick',
    visible: 'var(--average) and hitError.average != null',
    x: at,
    y: 'var(--barY) + var(--barHeight) / 2',
    points: [
      [0, -high],
      [wide, 0],
      [0, high],
      [-wide, 0],
    ],
    fill: colour,
  };
}
