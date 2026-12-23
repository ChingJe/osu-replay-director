import type { LayoutRect } from '@ord/core';
import { buttonsInFree, freeArea } from '@ord/core/edit';
import { COVERED_BY_ANY } from '../packages/web/src/geometry/platform-areas.ts';

/** How far a box reaches into what a platform covers of a vertical video, reference pixels; 0: it does not. */
export function reachIntoCovered(box: {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}): number {
  const into = ({ x, y, width, height }: LayoutRect): number =>
    Math.min(box.x1 - x, box.y1 - y, x + width - box.x0, y + height - box.y0);
  const free = freeArea(COVERED_BY_ANY);
  return Math.max(
    0,
    free.x - box.x0,
    free.y - box.y0,
    box.x1 - (free.x + free.width),
    box.y1 - (free.y + free.height),
    into(buttonsInFree(COVERED_BY_ANY)!),
  );
}
