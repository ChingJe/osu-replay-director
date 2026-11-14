/**
 * Where the pointer is over the timeline while files are dragged over it: the video time under it
 * (on a frame), the track lane, and the geometry the marks are drawn with.
 */

import { AXIS_PAD, onFrame } from './axis.ts';
import { HEAD_W } from './view.ts';

export interface DropSite {
  /** The video time under the pointer, on a frame, ms. */
  readonly at: number;
  /** The lane of the track under the pointer (any kind); null over a header, the ruler or empty space. */
  readonly lane: HTMLElement | null;
  /** The id of that track; null for none. */
  readonly track: string | null;
  /** The x, in a lane, of video time `ms`. */
  laneX(ms: number): number;
  /** The x, in the grid, of video time `ms`. */
  gridX(ms: number): number;
  readonly pxPerMs: number;
  readonly grid: HTMLElement;
}

/** The site at `clientX`, `clientY` of `grid`, which shows `pxPerMs` pixels for a millisecond. */
export function dropSiteAt(
  grid: HTMLElement,
  pxPerMs: number,
  frameMs: number,
  clientX: number,
  clientY: number,
): DropSite {
  const left = grid.getBoundingClientRect().left + HEAD_W + AXIS_PAD;
  const at = onFrame(Math.max(0, (clientX - left) / pxPerMs), frameMs);
  let lane: HTMLElement | null = null;
  for (const candidate of grid.querySelectorAll<HTMLElement>('.tl-lane[data-lane-kind]')) {
    const box = candidate.getBoundingClientRect();
    if (clientY >= box.top && clientY <= box.bottom) lane = candidate;
  }
  return {
    at,
    lane,
    track: lane?.dataset.lane ?? null,
    laneX: (ms) => AXIS_PAD + ms * pxPerMs,
    gridX: (ms) => HEAD_W + AXIS_PAD + ms * pxPerMs,
    pxPerMs,
    grid,
  };
}
