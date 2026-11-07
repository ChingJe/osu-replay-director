/** The video times the lanes show: the part on screen, and the larger part the ruler is drawn for. */

import { AXIS_PAD } from './axis.ts';
import type { Span } from './regions.ts';
import { HEAD_W } from './view.ts';

/** The video times on screen now, for a scroller scrolled to `scrollLeft` and `width` px wide. */
export function viewSpanOf(
  scroller: Pick<HTMLElement, 'scrollLeft' | 'clientWidth'>,
  pxPerMs: number,
): Span {
  const left = scroller.scrollLeft - HEAD_W - AXIS_PAD;
  const width = scroller.clientWidth || 1600;
  return { start: Math.max(0, left / pxPerMs), end: (left + width) / pxPerMs };
}

/** The times the ruler is drawn for: those on screen and a screen's width on each side. */
export function drawnSpanOf(view: Span): Span {
  const around = view.end - view.start;
  return { start: Math.max(0, view.start - around), end: view.end + around };
}
