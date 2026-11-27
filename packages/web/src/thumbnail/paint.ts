/** The colours and fills of thumbnail drawing, on either kind of 2D canvas. */

import type { Fill, ThumbnailColour } from '@ord/core';

/** A 2D context of a page's canvas or of an offscreen one (exports draw on the latter). */
export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A box in reference pixels. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** `colour` as `#rrggbb`: the accent for `accent`. */
export function hexColourOf(colour: ThumbnailColour, accent: string): string {
  return colour === 'accent' ? accent : colour;
}

/** `#rrggbb` (or the accent) at `alpha`, as a CSS colour. */
export function rgba(colour: ThumbnailColour, accent: string, alpha: number): string {
  const value = Number.parseInt(hexColourOf(colour, accent).slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

/**
 * What `fill` paints `box` with: its colour, or a gradient down it (`v`), across it (`h`) or from
 * its top left corner to its bottom right (`d`), starting at `start` of the way (text starts a
 * little down, so that the top of the letters keeps the first colour).
 */
export function fillPaint(
  context: Canvas2D,
  fill: Fill,
  box: Box,
  accent: string,
  start = 0,
): string | CanvasGradient {
  if (fill.kind === 'solid') return hexColourOf(fill.colour, accent);
  const { x, y, w, h } = box;
  const gradient =
    fill.direction === 'h'
      ? context.createLinearGradient(x, 0, x + w, 0)
      : fill.direction === 'd'
        ? context.createLinearGradient(x, y, x + w, y + h)
        : context.createLinearGradient(0, y, 0, y + h);
  gradient.addColorStop(start, hexColourOf(fill.from, accent));
  gradient.addColorStop(1, hexColourOf(fill.to, accent));
  return gradient;
}

/** A rounded rectangle's path (`radius` kept within half its sides). */
export function roundedBox(context: Canvas2D, box: Box, radius: number): void {
  context.beginPath();
  context.roundRect(
    box.x,
    box.y,
    box.w,
    box.h,
    Math.max(0, Math.min(radius, box.w / 2, box.h / 2)),
  );
}
