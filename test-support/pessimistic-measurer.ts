/**
 * A text measurer that errs on the wide side, for the layout checks: a Latin letter is 0.62 of
 * the font size wide, a digit 0.6, a full-width character (Japanese, Chinese, Korean) 1.0. A
 * real font is narrower for most letters and about this wide for a capital W, so a layout that
 * leaves room for these widths holds with the fonts the application ships and with the system
 * fonts of other languages. The ascent is 0.8 of the size and the descent 0.2, as in the fixed
 * width measurer the frame tests use; a shadow adds its distance to the width as PixiJS does.
 */
import type { TextMeasurer, TextRun } from '../packages/core/src/style-packs/run/text-measure.ts';

/** Whether `character` is drawn full width: CJK ideographs, kana, Hangul and full-width forms. */
function isFullWidth(character: string): boolean {
  const code = character.codePointAt(0)!;
  return (
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}

/** The width of `character` in sizes of the font. */
function widthOf(character: string): number {
  if (character >= '0' && character <= '9') return 0.6;
  return isFullWidth(character) ? 1 : 0.62;
}

/** Greedy word wrap of `text` into lines of at most `width`, breaking inside a word that is longer. */
function breakLines(text: string, width: number, run: TextRun): string[] {
  const glyph = (character: string): number => widthOf(character) * run.size + run.letterSpacing;
  const measure = (characters: readonly string[]): number =>
    characters.reduce((sum, character) => sum + glyph(character), 0);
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

export const PESSIMISTIC_MEASURER: TextMeasurer = {
  measure: (run) => {
    const lineWidth = (text: string): number =>
      [...text].reduce(
        (sum, character) => sum + widthOf(character) * run.size + run.letterSpacing,
        0,
      );
    const lines =
      run.wrapWidth === undefined ? [run.text] : breakLines(run.text, run.wrapWidth, run);
    return {
      width: Math.max(...lines.map(lineWidth)) + run.shadowDistance,
      ascent: run.size * 0.8,
      descent: run.size * 0.2,
      capHeight: run.size * 0.7,
      leftBearing: 0,
      rightBearing: 0,
      lines: lines.map(lineWidth),
      lineHeight: run.size * (run.lineHeight ?? 1),
    };
  },
};
