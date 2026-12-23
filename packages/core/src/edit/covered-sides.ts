import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';

/** How far a platform's buttons and texts reach in from each edge of the vertical frame, reference pixels. */
export interface CoveredSides {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** What `sides` leave free of the vertical frame. */
export function freeArea({ top, bottom, left, right }: CoveredSides): LayoutRect {
  const { width, height } = REFERENCE_FRAMES.vertical;
  return { x: left, y: top, width: width - left - right, height: height - top - bottom };
}
