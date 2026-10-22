/** Helpers the image drawers share: image sizes, glows and text. */

import { textShape, textWidth } from '../glyphs.ts';
import { Surface, type Sdf } from '../raster.ts';
import { BLACK, CAP, WEIGHT, type TextPaint } from './look.ts';

/** Adds one image under its file name. */
export type AddImage = (name: string, surface: Surface) => void;

/** Rounds up to an even number so that the centre falls on a pixel corner. */
export const even = (n: number): number => 2 * Math.ceil(n / 2);

/** How far a glow reaches beyond its shape. */
export const glowReach = (blur: number): number => Math.ceil(blur * 1.5);

export function square(radius: number, draw: (s: Surface) => void): Surface {
  const s = new Surface(even(radius * 2 + 4), even(radius * 2 + 4));
  draw(s);
  return s;
}

interface GlyphImage {
  surface: Surface;
  /** Image width minus the ink advance a glyph should take, for `skin.ini` overlaps. */
  spare: number;
}

/**
 * Draws one line of text centred in its own image.
 *
 * @param capHeight Cap height in image pixels.
 * @param gap Ink gap between glyphs in image pixels.
 */
export function drawText(
  text: string,
  capHeight: number,
  paint: TextPaint,
  options: { gap?: number; digitCell?: number; padding?: number; shadow?: boolean } = {},
): GlyphImage {
  const em = capHeight / CAP;
  const pen = WEIGHT[paint.weight] * em;
  const gap = options.gap ?? 0.12 * capHeight;
  const layout = {
    height: capHeight,
    pen,
    gap,
    ...(options.digitCell !== undefined ? { digitCell: options.digitCell } : {}),
  };
  const inkWidth = textWidth(text, layout) + pen;
  const glowBlur = paint.glow ? (paint.glow.blur * capHeight) / 128 : 0;
  const shadowBlur = options.shadow ? capHeight * 0.12 : 0;
  const pad = Math.max(2, glowReach(glowBlur), glowReach(shadowBlur)) + (options.padding ?? 0);
  // Commas hang below the baseline.
  const descent = text.includes(',') ? 0.2 * capHeight : 0;
  const width = even(inkWidth + pad * 2);
  const height = even(capHeight + pen + descent * 2 + pad * 2);
  const s = new Surface(width, height);
  const { shape } = textShape(text, {
    ...layout,
    x: (width - inkWidth) / 2 + pen / 2,
    y: (height - capHeight) / 2,
  });
  if (shadowBlur > 0)
    s.fill(shape, BLACK, { alpha: 0.5, glow: { colour: BLACK, blur: shadowBlur } });
  s.fill(
    shape,
    paint.colour,
    paint.glow ? { glow: { colour: paint.glow.colour, blur: glowBlur } } : {},
  );
  return { surface: s, spare: width - inkWidth };
}

/** The outline of a shape, `width` pixels wide, centred on its edge. */
export function ringOf(shape: Sdf, width: number): Sdf {
  return (x, y) => Math.abs(shape(x, y)) - width / 2;
}
