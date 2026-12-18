/**
 * What the bundled fonts measure, by face (a font at a weight, upright or italic): the widths and
 * heights that expressions estimate text by, since text cannot be measured in an expression.
 * Measured with the font files the application bundles (`packages/web/src/fonts`), loaded in
 * Chromium and drawn by the renderer. A face that is not here has not been measured.
 */

import type { FontId } from './theme.ts';

/** A font at a weight, upright or italic. */
export interface FontFace {
  readonly font: FontId;
  readonly weight: number;
  readonly italic: boolean;
}

/** The advance widths of a face's figures, as a share of the text's size. */
export interface FigureWidths {
  /** The widest digit. */
  readonly digit: number;
  /** The average digit. */
  readonly average: number;
  readonly comma: number;
}

type FaceKey = `${FontId} ${number}` | `${FontId} ${number} italic`;

function keyOf(face: FontFace): FaceKey {
  return face.italic ? `${face.font} ${face.weight} italic` : `${face.font} ${face.weight}`;
}

/**
 * The widest digit (what a figure is estimated by when nothing may overlap it), the average digit
 * and the comma, to two places. Nunito has digits of one width at both weights; Outfit's widest is
 * the zero.
 */
export const FIGURE_WIDTHS: Readonly<Partial<Record<FaceKey, FigureWidths>>> = {
  'nunito 800': { digit: 0.6, average: 0.6, comma: 0.26 },
  'nunito 900': { digit: 0.6, average: 0.6, comma: 0.27 },
  'saira-semi-condensed 800': { digit: 0.59, average: 0.54, comma: 0.29 },
  'outfit 300': { digit: 0.66, average: 0.54, comma: 0.27 },
  'outfit 800': { digit: 0.67, average: 0.56, comma: 0.29 },
  'outfit 900': { digit: 0.68, average: 0.57, comma: 0.29 },
  'jetbrains-mono 600': { digit: 0.6, average: 0.6, comma: 0.6 },
};

/**
 * The average advance of a letter of a name: the mean over forty names of mixed case and 4 to 11
 * characters (nothing but Latin letters and a digit or an underscore here and there). A name of
 * wide capitals is wider than this says.
 */
const NAME_GLYPHS: Readonly<Partial<Record<FaceKey, number>>> = {
  'nunito 800': 0.55,
  'nunito 900': 0.55,
  'saira-semi-condensed 800': 0.48,
  'newsreader 400 italic': 0.48,
  'outfit 800': 0.56,
  'jetbrains-mono 700': 0.6,
};

/**
 * How far the letters rise above their baseline, measured as the renderer measures a font at the
 * sizes the cards write (22 to 64 px); the renderer rounds the rise to whole pixels, so another
 * size is good to about 1 px.
 */
const ASCENTS: Readonly<Partial<Record<FaceKey, number>>> = {
  'nunito 700': 1,
  'outfit 700': 1,
  'saira-semi-condensed 700': 0.94,
  'jetbrains-mono 500': 1,
};

function measured<T>(
  table: Readonly<Partial<Record<FaceKey, T>>>,
  what: string,
  face: FontFace,
): T {
  const value = table[keyOf(face)];
  if (value === undefined) throw new RangeError(`The ${what} of ${keyOf(face)} were not measured`);
  return value;
}

/** The advance widths of the figures of `face`. */
export function figureWidths(face: FontFace): FigureWidths {
  return measured(FIGURE_WIDTHS, 'figure widths', face);
}

/** The average advance of a letter of a name in `face`. */
export function nameGlyph(face: FontFace): number {
  return measured(NAME_GLYPHS, 'name glyphs', face);
}

/** How far the letters of `face` rise above their baseline. */
export function ascent(face: FontFace): number {
  return measured(ASCENTS, 'ascents', face);
}
