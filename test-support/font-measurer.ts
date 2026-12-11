/**
 * A text measurer that knows the fonts the application ships: each letter is as wide as the
 * font's own (see `font-widths.ts`), at the weight and slant the text asks for, plus the letter
 * spacing, where the fixed-width measurers of the other tests give every font the same width. The
 * fonts of the roles of a theme (`display`, `body`, `numbers`) are those the theme names. The
 * ascent and the descent are those PixiJS measures (the ink of a few letters, see `font-ink.ts`),
 * the height of a capital is the font's; what the measurers of the
 * tests share with it: a shadow adds its distance to the width as PixiJS does, and a text that
 * wraps breaks at spaces and, inside a word longer than the line, between letters. The optical
 * size of a font that has the axis is the run's size, as the browser sets it. Kerning and the side
 * bearings are not known (the bearings are 0).
 */
import type { TextMeasurer, TextRun } from '../packages/core/src/style-packs/run/text-measure.ts';
import { FONT_IDS, FONT_ROLES } from '../packages/core/src/theme/theme.ts';
import type { FontId, FontRole } from '../packages/core/src/theme/theme.ts';
import { fontWidths } from './font-widths.ts';

/** The font a run asks for: a role of the theme, one of the shipped fonts, or any other (the theme's body). */
function fontOf(run: TextRun, fonts: Readonly<Record<FontRole, FontId>>): FontId {
  if ((FONT_ROLES as readonly string[]).includes(run.font)) return fonts[run.font as FontRole];
  return (FONT_IDS as readonly string[]).includes(run.font) ? (run.font as FontId) : fonts.body;
}

/** Greedy word wrap of `text` into lines of at most `width`, breaking inside a word that is longer. */
function breakLines(text: string, width: number, widthOf: (character: string) => number): string[] {
  const measure = (characters: readonly string[]): number =>
    characters.reduce((sum, character) => sum + widthOf(character), 0);
  const lines: string[] = [];
  let line: string[] = [];
  const flush = (): void => {
    lines.push(line.join(''));
    line = [];
  };
  for (const word of text.split(' ')) {
    const characters = [...word];
    const joined = line.length === 0 ? characters : [...line, ' ', ...characters];
    if (measure(joined) <= width) {
      line = joined;
      continue;
    }
    if (line.length > 0) flush();
    for (const character of characters) {
      if (line.length > 0 && measure([...line, character]) > width) flush();
      line.push(character);
    }
  }
  flush();
  return lines;
}

/** A measurer of text in the shipped fonts, the roles being the fonts `fonts` names. */
export function fontMeasurer(fonts: Readonly<Record<FontRole, FontId>>): TextMeasurer {
  return {
    measure: (run) => {
      const widths = fontWidths(fontOf(run, fonts), run.weight, run.italic === true, run.size);
      const glyph = (character: string): number =>
        widths.advance(character) * run.size + run.letterSpacing;
      const widthOf = (text: string): number => [...text].reduce((sum, c) => sum + glyph(c), 0);
      const lines =
        run.wrapWidth === undefined ? [run.text] : breakLines(run.text, run.wrapWidth, glyph);
      return {
        width: Math.max(...lines.map(widthOf)) + run.shadowDistance,
        ascent: widths.ascent * run.size,
        descent: widths.descent * run.size,
        capHeight: (widths.capHeight > 0 ? widths.capHeight : 0.7) * run.size,
        leftBearing: 0,
        rightBearing: 0,
        lines: lines.map(widthOf),
        lineHeight: run.size * (run.lineHeight ?? widths.ascent + widths.descent),
      };
    },
  };
}
