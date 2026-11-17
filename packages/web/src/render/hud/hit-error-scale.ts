/**
 * What the hit error displays share: a scale of timing errors from -50 to +50 window across a
 * width, the 50, 100 and 300 windows as bands centred on it, and the recent hits as marks at
 * their errors, the oldest under the newer ones.
 */

import type { Container } from 'pixi.js';
import type { HitWindows } from '@ord/core';
import type { HitErrorMark } from '../types.ts';

/** The most marks shown at once. */
export const MAX_HIT_ERROR_MARKS = 50;

/** How long a mark takes to fade out, in real ms. */
export const HIT_ERROR_FADE_MS = 10_000;

/** How long the meter's arrow takes to move to a new average, in real ms. */
export const HIT_ERROR_ARROW_MS = 800;

/** Where the scale lies: from `left`, `2 × halfWidth` pixels wide, 0 ms in the middle. */
export interface ErrorScale {
  readonly left: number;
  readonly halfWidth: number;
}

/** A window of the bands, widest first. */
export type ErrorWindow = '50' | '100' | '300';

/**
 * Calls `draw` with the left edge and the width of each window's band (the 50 window fills the
 * scale), the 50 first.
 */
export function windowBands(
  windows: Readonly<HitWindows>,
  scale: ErrorScale,
  draw: (x: number, width: number, window: ErrorWindow) => void,
): void {
  for (const [window, ms] of [
    ['50', windows.hit50],
    ['100', windows.hit100],
    ['300', windows.hit300],
  ] as const) {
    const half = scale.halfWidth * Math.min(1, ms / windows.hit50);
    draw(scale.left + scale.halfWidth - half, half * 2, window);
  }
}

/**
 * Places `views` for the recent hits `marks` (the latest first): the oldest in the first view,
 * each at its timing error (clamped to the scale, whose ends are `halfWindow` ms), the views
 * left over hidden. `style` gives a shown view its colour and opacity.
 */
export function placeMarks(
  views: readonly Container[],
  marks: readonly HitErrorMark[],
  halfWindow: number,
  scale: ErrorScale,
  style: (view: Container, mark: HitErrorMark) => void,
): void {
  const shown = Math.min(marks.length, views.length);
  for (let index = 0; index < views.length; index++) {
    const view = views[index]!;
    const mark = index < shown ? marks[shown - 1 - index]! : undefined;
    view.visible = mark !== undefined;
    if (mark === undefined) continue;
    const position = Math.max(-1, Math.min(1, mark.offset / halfWindow));
    view.x = scale.left + scale.halfWidth * (1 + position);
    style(view, mark);
  }
}
