import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import type { Bounds } from './clip-bounds.ts';

/** How far what is cut off or covered reaches in from each edge of the vertical frame, reference pixels. */
export interface CoveredSides {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface CoveredArea extends CoveredSides {
  /** The block the platform's buttons stand on, up to the right edge of the frame, reference pixels. */
  readonly buttons?: Readonly<{ left: number; top: number; bottom: number }>;
}

/** What the four sides leave free; the buttons may stand in it. */
export function freeArea({ top, bottom, left, right }: CoveredSides): LayoutRect {
  const { width, height } = REFERENCE_FRAMES.vertical;
  return { x: left, y: top, width: width - left - right, height: height - top - bottom };
}

/** The part of the buttons' block that the four sides leave free; null when there is none. */
export function buttonsInFree(area: CoveredArea): LayoutRect | null {
  if (area.buttons === undefined) return null;
  const free = freeArea(area);
  const x = Math.max(free.x, area.buttons.left);
  const y = Math.max(free.y, area.buttons.top);
  const width = free.x + free.width - x;
  const height = Math.min(free.y + free.height, area.buttons.bottom) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/**
 * Whether a box reaches more than `slack` into what is covered beside it, at its own height. One
 * that stands wholly on the buttons' block does not, nor does one at a side whose edge of the frame
 * it touches: both are there on purpose.
 */
export function reachesCovered(
  { left, top, right, bottom }: Bounds,
  area: CoveredArea,
  slack: number,
): boolean {
  const { buttons } = area;
  if (
    buttons !== undefined &&
    left >= buttons.left - slack &&
    top >= buttons.top - slack &&
    bottom <= buttons.bottom + slack
  ) {
    return false;
  }
  const free = freeArea(area);
  const { width } = REFERENCE_FRAMES.vertical;
  const isAtLeft = left > slack && left < free.x - slack;
  const isAtRight = right < width - slack && right > free.x + free.width + slack;
  if (isAtLeft || isAtRight) return true;
  const block = buttonsInFree(area);
  return (
    block !== null &&
    right > block.x + slack &&
    bottom > block.y + slack &&
    top < block.y + block.height - slack
  );
}
