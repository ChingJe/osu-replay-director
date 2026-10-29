/**
 * Where the key trail's bars are at a time, worked out from the key's presses alone: every press
 * leaves a bar that drifts left at a constant speed from the lane's right edge (now), as long as
 * the key was held, fading with its distance from that edge. A pure function of the time and the
 * presses, so that seeking, playing on and exporting show the same bars.
 */

import type { KeyPress } from '@ord/core';

/** The lane the bars drift along. */
export interface TrailLane {
  /** Its width, pixels; the right edge is the present. */
  readonly width: number;
  /** How far a bar drifts per ms of beatmap time, pixels. */
  readonly pixelsPerMs: number;
  /** How much a bar has faded at the left edge, 0 (not at all) to 1 (gone). */
  readonly fade: number;
}

/** A bar of the trail, in pixels of the lane. */
export interface TrailBar {
  readonly x: number;
  readonly width: number;
  readonly alpha: number;
}

/** The narrowest bar a press leaves, pixels: a tap of no length still shows. */
export const MIN_BAR_WIDTH = 2;

/** How far `speed` pixels per real second drift per ms of beatmap time at `clockRate`. */
export function trailPixelsPerMs(speed: number, clockRate: number): number {
  return speed / 1000 / (clockRate > 0 ? clockRate : 1);
}

/** How many of `presses` went down at or before `time`. */
function pressedBy(presses: readonly KeyPress[], time: number): number {
  let low = 0;
  let high = presses.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (presses[middle]!.down <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * The bars of `presses` (one key's, in time order, never overlapping) in `lane` at beatmap time
 * `time`, oldest first, each cut at the lane's left edge.
 */
export function trailBarsAt(
  presses: readonly KeyPress[],
  time: number,
  lane: TrailLane,
): TrailBar[] {
  const { width, pixelsPerMs, fade } = lane;
  if (!(pixelsPerMs > 0) || width <= 0) return [];
  const bars: TrailBar[] = [];
  for (let index = pressedBy(presses, time) - 1; index >= 0; index--) {
    const press = presses[index]!;
    const end = Math.min(press.up, time);
    const right = width - (time - end) * pixelsPerMs;
    // Each earlier press ended before this one: none of them is in the lane either.
    if (right <= 0) break;
    const start = Math.max(0, width - (time - press.down) * pixelsPerMs);
    const left = Math.max(0, Math.min(start, right - MIN_BAR_WIDTH));
    const distance = (width - right) / width;
    const alpha = Math.max(0, Math.min(1, 1 - fade * distance));
    if (alpha > 0) bars.push({ x: left, width: right - left, alpha });
  }
  return bars.reverse();
}
