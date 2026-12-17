/** The health of a scale set: a tick scale each side of the middle with the health as a band along it. */

import type { StyleNode } from '../../types.ts';
import type { HealthScale } from './token-types.ts';

/** One scale: the track, the band with its dark edge, the ticks. `side` is the side of the box it is on. */
function scale(shape: HealthScale, track: string, side: 'left' | 'right'): StyleNode[] {
  const left = side === 'left';
  const origin = left ? '0' : 'box.width - var(--frameWidth)';
  const from = left ? 'var(--fillWidth) * (1 - var(--level))' : '0';
  const length = 'var(--fillWidth) * var(--level)';
  const at = (offset: string): string => `${origin} + ${offset}`;
  // The ticks are 1 px wide and the first and the last stand inside the scale's ends.
  const tick = `index * (var(--frameWidth) - 1) / ${shape.ticks}`;
  const middle = `(${tick} + 0.5)`;
  const long = `mod(index, ${shape.every}) == 0`;
  return [
    {
      type: 'rect',
      id: `track-${side}`,
      x: origin,
      y: shape.track.y,
      width: 'var(--frameWidth)',
      height: shape.track.height,
      fill: track,
    },
    {
      type: 'rect',
      id: `edge-${side}`,
      visible: 'var(--level) > 0',
      x: at(`${from} - ${shape.edge}`),
      y: shape.band.y - shape.edge,
      width: `${length} + ${2 * shape.edge}`,
      height: shape.band.height + 2 * shape.edge,
      fill: shape.edgeInk,
    },
    {
      type: 'rect',
      id: `fill-${side}`,
      x: at(from),
      y: shape.band.y,
      width: length,
      height: shape.band.height,
      fill: 'var(--colour)',
    },
    {
      type: 'repeat',
      id: `ticks-${side}`,
      count: shape.ticks + 1,
      max: shape.ticks + 1,
      item: {
        type: 'rect',
        id: `tick-${side}`,
        x: at(tick),
        y: `${shape.tickBase} - (${long} ? ${shape.major} : ${shape.minor})`,
        width: 1,
        height: `${long} ? ${shape.major} : ${shape.minor}`,
        fill: `(${middle} >= ${from} - 0.5 and ${middle} <= ${from} + ${length} + 0.5) ? var(--colour) : ${shape.restInk}`,
      },
    },
  ];
}

/** The two scales, the left one running to the gap and the right one from it. */
export function scaleBars(shape: HealthScale, track: string): StyleNode[] {
  return [...scale(shape, track, 'left'), ...scale(shape, track, 'right')];
}
