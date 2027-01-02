/** The desk of Horns, the girl: a smaller tablet than the cat's, with the keys further back. */

import type { DeskLayout } from './projection.ts';

export const HORNS_DESK: DeskLayout = {
  from: 133,
  at: [668, 1131],
  desk: { x0: -2, x1: 282, t0: 0, t1: 160, r: 8, bottom: -12 },
  tablet: { x0: 44, x1: 176, t0: 27, t1: 131, r: 8, top: 6 },
  area: { x0: 67, x1: 170, t0: 35, t1: 123, r: 3 },
  penSpan: { x0: 84.5, x1: 152.5, t0: 53, t1: 105, r: 0 },
  pad: { x0: 30, x1: 177, t0: 14, t1: 140, r: 6, top: 1.5 },
  mouseSpan: { x0: 74, x1: 134, t0: 57, t1: 102, r: 0 },
  keys: [
    { x0: 220, x1: 253, t0: 52, t1: 90, r: 7 },
    { x0: 184, x1: 217, t0: 52, t1: 90, r: 7 },
  ],
};
