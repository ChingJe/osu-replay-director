/**
 * The outline a theme gives the texts of a style (`theme.outline`, a share of the letter height,
 * and `theme.outlineColour`), in place of the style's own.
 */

import type { Mutable, TextFrame, TextPlate } from './frame-types.ts';
import { colourOfHex, isColour, relativeLuminance } from './values.ts';
import type { Colour, Value } from './values.ts';

/** The least contrast (WCAG 2) of the surface with a text for it to be the outline's colour. */
const LEAST_CONTRAST = 2;

const contrast = (one: Colour, other: Colour): number => {
  const [low, high] = [relativeLuminance(one), relativeLuminance(other)].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05);
};

/** The surface colour, or black or white where that is too close to one of the letters' colours. */
function automatic(surface: Colour, letters: readonly Colour[]): Colour {
  const least = (colour: Colour): number =>
    Math.min(...letters.map((letter) => contrast(colour, letter)));
  if (least(surface) >= LEAST_CONTRAST) return surface;
  const black = colourOfHex('#000000')!;
  const white = colourOfHex('#ffffff')!;
  return least(black) >= least(white) ? black : white;
}

/**
 * The outline of letters of the colours `letters`, `size` px high and drawn `scale` times that,
 * with the width in the letters' own px; null when `theme` sets no width or 0.
 */
export function themeOutline(
  theme: ReadonlyMap<string, Value>,
  letters: readonly Colour[],
  size: number,
  scale = 1,
): { width: number; colour: Colour } | null {
  const share = theme.get('theme.outline');
  if (typeof share !== 'number' || share <= 0) return null;
  const chosen = theme.get('theme.outlineColour') ?? null;
  const colour = isColour(chosen)
    ? chosen
    : automatic(theme.get('theme.surfaceSolid') as Colour, letters);
  return { width: Math.max(share * size, 1 / scale), colour };
}

/** The colours the glyphs of `frame` show, its tint included. */
function lettersOf(frame: TextFrame): Colour[] {
  const own = frame.gradient?.stops.map((stop) => stop.colour) ?? [frame.colour];
  const { tint } = frame;
  if (tint === null) return own;
  return own.map(({ r, g, b, a }) => ({
    kind: 'colour',
    r: (r * tint.r) / 255,
    g: (g * tint.g) / 255,
    b: (b * tint.b) / 255,
    a: a * tint.a,
  }));
}

const isSeen = ({ fill, stroke }: TextPlate): boolean =>
  !isColour(fill) || fill.a > 0 || (stroke !== null && stroke.colour.a > 0);

/**
 * Gives `frame` the outline of `theme`. A text on something the style colours itself (`onChip`, or
 * a plate of its own that can be seen) keeps what the style wrote; a width of 0 takes any away.
 */
export function outlineByTheme(
  frame: Mutable<TextFrame>,
  theme: ReadonlyMap<string, Value>,
  onChip: boolean,
): void {
  const share = theme.get('theme.outline');
  if (typeof share !== 'number') return;
  if (share <= 0) {
    delete frame.outline;
    return;
  }
  if (onChip || (frame.plate !== undefined && isSeen(frame.plate))) return;
  const letters = lettersOf(frame);
  const scale = (frame.shrinkBoth === true ? frame.shrink : 1) * (frame.fitScale ?? 1);
  const { width, colour } = themeOutline(theme, letters, frame.size, scale)!;
  const alpha = Math.max(...letters.map((letter) => letter.a));
  frame.outline = { width, colour: { ...colour, a: alpha } };
  const layered =
    frame.glow !== undefined || frame.gradient !== undefined || frame.tint !== null;
  if (!layered) frame.outline.joined = true;
}
