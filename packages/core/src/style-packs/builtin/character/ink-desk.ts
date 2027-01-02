/** The desk of Ink, the black cat. */

import type { DeskLayout } from './projection.ts';

export const INK_DESK: DeskLayout = {
  from: 124,
  at: [1000, 1056],
  desk: { x0: -19, x1: 273, t0: 0, t1: 162, r: 8, bottom: -12 },
  tablet: { x0: 26, x1: 176, t0: 32, t1: 146, r: 8, top: 6 },
  area: { x0: 49, x1: 170, t0: 40, t1: 138, r: 3 },
  penSpan: { x0: 69.5, x1: 149.5, t0: 59, t1: 119, r: 0 },
  pad: { x0: 9, x1: 174, t0: 14, t1: 153, r: 6, top: 1.5 },
  mouseSpan: { x0: 61, x1: 127, t0: 62, t1: 111.5, r: 0 },
  keys: [
    { x0: 217, x1: 250, t0: 64, t1: 102, r: 7 },
    { x0: 181, x1: 214, t0: 64, t1: 102, r: 7 },
  ],
};
