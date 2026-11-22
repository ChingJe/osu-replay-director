/** The video times the lanes show: the part on screen, and the larger part the ruler is drawn for. */

import { AXIS_PAD } from './axis.ts';
import type { Span } from './regions.ts';
import { HEAD_W } from './view.ts';

/**
 * The video times on screen now, for a scroller scrolled to `scrollLeft` and `width` px wide (0
 * while it is not laid out, when a screen of 1600 px is taken).
 */
export function viewSpanOf(
  scroller: Pick<HTMLElement, 'scrollLeft'>,
  width: number,
  pxPerMs: number,
): Span {
  const left = scroller.scrollLeft - HEAD_W - AXIS_PAD;
  return { start: Math.max(0, left / pxPerMs), end: (left + (width || 1600)) / pxPerMs };
}

/** The times the ruler is drawn for: those on screen and a screen's width on each side. */
export function drawnSpanOf(view: Span): Span {
  const around = view.end - view.start;
  return { start: Math.max(0, view.start - around), end: view.end + around };
}
