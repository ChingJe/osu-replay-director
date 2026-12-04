/**
 * A text measurer that needs no fonts: every character is half the font size wide (plus the
 * letter spacing), a shadow adds its distance to the width as PixiJS does, the ascent is 0.8 of
 * the size and the descent 0.2, a line is the size high, and a text that wraps breaks at spaces
 * and inside a word that is longer than the line. For a frame that is only compared with another
 * frame measured the same way (nothing is drawn from it); the renderer measures with the real fonts.
 */

import type { TextMeasurer } from './text-measure.ts';

/** Greedy word wrap of `text` into lines of at most `width`, each character `glyph` wide. */
function breakLines(text: string, width: number, glyph: number): string[] {
  const fit = Math.max(1, Math.floor(width / glyph));
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    let rest = [...word];
    const joined = line === '' ? rest.length : [...line].length + 1 + rest.length;
    if (joined <= fit) {
      line = line === '' ? word : `${line} ${word}`;
      continue;
    }
    if (line !== '') lines.push(line);
    line = '';
    while (rest.length > fit) {
      lines.push(rest.slice(0, fit).join(''));
      rest = rest.slice(fit);
    }
    line = rest.join('');
  }
  lines.push(line);
  return lines;
}

export const ESTIMATED_MEASURER: TextMeasurer = {
  measure: (run) => {
    const glyph = run.size * 0.5 + run.letterSpacing;
    const widthOf = (text: string): number => [...text].length * glyph;
    const lines =
      run.wrapWidth === undefined ? [run.text] : breakLines(run.text, run.wrapWidth, glyph);
    return {
      width: Math.max(...lines.map(widthOf)) + run.shadowDistance,
      ascent: run.size * 0.8,
      descent: run.size * 0.2,
      capHeight: run.size * 0.7,
      leftBearing: 0,
      rightBearing: 0,
      lines: lines.map(widthOf),
      lineHeight: run.size * (run.lineHeight ?? 1),
    };
  },
};
