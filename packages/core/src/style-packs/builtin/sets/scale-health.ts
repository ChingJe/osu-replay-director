/** The health of a scale set: a tick scale each side of the middle with the health as a band along it. */

import type { StyleNode } from '../../types.ts';
import { tickRow } from '../tick-scale.ts';
import type { HealthScale } from './health-token-types.ts';

/** One scale: the track, the band with its dark edge, the ticks. `side` is the side of the box it is on. */
function scale(
  shape: HealthScale,
  track: string,
  side: 'left' | 'right',
  room: number,
): StyleNode[] {
  const left = side === 'left';
  const origin = left ? `${room}` : `box.width - var(--frameWidth) - ${room}`;
  const from = left ? 'var(--fillWidth) * (1 - var(--level))' : '0';
  const length = 'var(--fillWidth) * var(--level)';
  const at = (offset: string): string => `${origin} + ${offset}`;
  // The ticks are 1 px wide and the first and the last stand inside the scale's ends.
  const tick = `index * (var(--frameWidth) - 1) / ${shape.ticks}`;
  const middle = `(${tick} + 0.5)`;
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
      outlineEdge: { auto: true },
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
    tickRow({
      id: `ticks-${side}`,
      itemId: `tick-${side}`,
      count: shape.ticks + 1,
      every: shape.every,
      long: shape.major,
      short: shape.minor,
      x: at(tick),
      y: (_, height) => `${shape.tickBase} - (${height})`,
      fill: `(${middle} >= ${from} - 0.5 and ${middle} <= ${from} + ${length} + 0.5) ? var(--colour) : ${shape.restInk}`,
    }),
  ];
}

/** The two scales, the left one running to the gap and the right one from it, `room` from the box's sides. */
export function scaleBars(shape: HealthScale, track: string, room: number): StyleNode[] {
  return [...scale(shape, track, 'left', room), ...scale(shape, track, 'right', room)];
}
