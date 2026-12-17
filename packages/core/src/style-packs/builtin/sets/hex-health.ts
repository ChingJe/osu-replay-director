/** The health bars of a cut set: two pointed bars with a light line through the fill. */

import type { StyleNode } from '../../types.ts';
import type { HealthHex } from './health-token-types.ts';

/** The outline of a hexagon bar `width` wide (a number or an expression) and `height` high, its ends `tip` deep. */
function hexagon(width: string, height: number, tip: number | string): (number | string)[][] {
  return [
    [0, height / 2],
    [tip, 0],
    [`(${width}) - ${tip}`, 0],
    [width, height / 2],
    [`(${width}) - ${tip}`, height],
    [tip, height],
  ];
}

/**
 * The variables of the bars: the width of the frame each side of the gap and of the fill in it,
 * the depth of the fill's ends (at most half its length) and the same of the light line.
 */
export function hexVars(shape: HealthHex): Record<string, string> {
  return {
    level: 'clamp(var(--shown), 0, 1)',
    frameWidth: 'box.width / 2 - var(--gap) / 2',
    fillWidth: 'var(--frameWidth) * var(--level)',
    fillTip: `min(${shape.tip}, var(--fillWidth) / 2)`,
    coreWidth: `max(0, var(--fillWidth) - ${2 * shape.core.inset})`,
    coreTip: `min(${shape.core.height / 2}, var(--coreWidth) / 2)`,
  };
}

/** The two tracks, the two fills that shorten from the outside and the light line through each fill. */
export function hexBars(shape: HealthHex, track: string): StyleNode[] {
  const { y, height, tip, core } = shape;
  const left = 'var(--frameWidth) - var(--fillWidth)';
  const right = 'box.width - var(--frameWidth)';
  const frame = (id: string, x: number | string): StyleNode => ({
    type: 'polygon',
    id,
    x,
    y,
    points: hexagon('var(--frameWidth)', height, tip),
    fill: track,
  });
  const fill = (id: string, x: string): StyleNode => ({
    type: 'polygon',
    id,
    x,
    y,
    points: hexagon('var(--fillWidth)', height, 'var(--fillTip)'),
    fill: 'var(--colour)',
  });
  const line = (id: string, x: string): StyleNode => ({
    type: 'polygon',
    id,
    visible: `var(--fillWidth) > ${2 * core.inset}`,
    x,
    y: core.y,
    points: hexagon('var(--coreWidth)', core.height, 'var(--coreTip)'),
    fill: core.ink,
    opacity: core.alpha,
  });
  return [
    frame('track-left', 0),
    frame('track-right', right),
    fill('fill-left', left),
    fill('fill-right', right),
    line('core-left', `${left} + ${core.inset}`),
    line('core-right', `${right} + ${core.inset}`),
  ];
}
