/**
 * The ascent and descent PixiJS gives a text of each shipped font, in sizes of the text, for the
 * measurer that knows the fonts (`font-measurer.ts`).
 *
 * PixiJS does not use the font's own ascent and descent (`hhea`, or the `OS/2` typographic
 * values when the font asks for them: the two are the same in every shipped font, and are what
 * the browser calls the font's box). It measures the ink of the string `|ÉqÅ` plus `M` with the
 * canvas, so its ascent is the height of the tallest accent or bar and its descent the depth of
 * the `q`: for Saira Semi Condensed that is a text box 1.1 sizes high where the font's box is 1.57.
 * The ink moves with the weight of a variable font, so each font has one value for each weight
 * from 100 to 900 (the shipped files of Saira Semi Condensed: the nearest weight), read from
 * PixiJS at 200 px. A slanted or italic text is measured the same way and differs by less than
 * 0.015 of its size. The end-to-end check `font-measurer-ink.e2e.ts` reads the same numbers from
 * PixiJS in the renderer and fails when a font file changes them.
 */
import type { FontId } from '../packages/core/src/theme/theme.ts';

/** The weights the tables below are for. */
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

const INK: Readonly<Record<FontId, { ascent: readonly number[]; descent: readonly number[] }>> = {
  inter: {
    ascent: [0.965, 0.975, 0.985, 1.0, 1.005, 1.005, 1.01, 1.005, 1.01],
    descent: [0.235, 0.235, 0.235, 0.235, 0.235, 0.235, 0.235, 0.235, 0.235],
  },
  outfit: {
    ascent: [0.92, 0.94, 0.955, 0.97, 0.985, 0.99, 0.99, 0.985, 0.99],
    descent: [0.195, 0.2, 0.2, 0.2, 0.2, 0.2, 0.205, 0.205, 0.21],
  },
  nunito: {
    ascent: [0.985, 0.985, 0.99, 0.99, 0.99, 1.0, 1.005, 1.005, 1.015],
    descent: [0.185, 0.185, 0.185, 0.185, 0.185, 0.19, 0.19, 0.19, 0.19],
  },
  newsreader: {
    ascent: [0.95, 0.95, 0.95, 0.955, 0.95, 0.95, 0.95, 0.955, 0.955],
    descent: [0.235, 0.235, 0.235, 0.235, 0.235, 0.235, 0.23, 0.235, 0.235],
  },
  'saira-semi-condensed': {
    ascent: [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.905, 0.915, 0.915],
    descent: [0.195, 0.195, 0.195, 0.195, 0.195, 0.195, 0.2, 0.2, 0.2],
  },
  'jetbrains-mono': {
    ascent: [0.98, 0.99, 0.995, 0.995, 0.995, 1.0, 1.0, 1.005, 1.005],
    descent: [0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18],
  },
};

/** `values` (one for each of `WEIGHTS`) at `weight`, linearly between two of them. */
function at(values: readonly number[], weight: number): number {
  const clamped = Math.min(900, Math.max(100, weight));
  const index = Math.min(WEIGHTS.length - 2, Math.floor((clamped - 100) / 100));
  const share = (clamped - WEIGHTS[index]!) / 100;
  return values[index]! + (values[index + 1]! - values[index]!) * share;
}

/** The ascent and descent of the text of `font` at `weight`, in sizes of the text. */
export function inkBox(font: FontId, weight: number): { ascent: number; descent: number } {
  const ink = INK[font];
  return { ascent: at(ink.ascent, weight), descent: at(ink.descent, weight) };
}
