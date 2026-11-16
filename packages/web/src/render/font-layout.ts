/** Layout of text made of skin font sprites (`default-0`, `score-comma`, ...). */

import { formatAccuracy } from '@ord/core';
import type { RulesClient } from '@ord/core';

/** File name suffix of a character in a skin font, or null when fonts cannot show it. */
export function glyphSuffix(char: string): string | null {
  if (char >= '0' && char <= '9') return char;
  switch (char) {
    case ',':
      return 'comma';
    case '.':
      return 'dot';
    case '%':
      return 'percent';
    case 'x':
      return 'x';
    default:
      return null;
  }
}

/**
 * Places glyphs left to right and returns the total width.
 *
 * Each glyph advances by its width minus `overlap` (the `*Overlap` setting of
 * `skin.ini`: positive values pull glyphs together, negative ones add space).
 * The overlap applies between glyphs only, not after the last one.
 *
 * With `fixedWidth > 0` every glyph whose `fixed` flag is set occupies a cell
 * of that width and is centred in it, so changing digits do not move the
 * others (stable does this for the score and accuracy).
 *
 * @param widths Glyph widths; a missing glyph has width 0 and is skipped visually.
 * @param outX Receives the left x of each glyph.
 */
export function layoutGlyphs(
  widths: ArrayLike<number>,
  count: number,
  overlap: number,
  outX: number[],
  fixedWidth = 0,
  fixed: ArrayLike<boolean> | null = null,
): number {
  let x = 0;
  for (let i = 0; i < count; i++) {
    const width = widths[i]!;
    const cell = fixedWidth > 0 && (fixed === null || fixed[i]!) ? fixedWidth : width;
    outX[i] = x + (cell - width) / 2;
    x += cell;
    if (i < count - 1) x -= overlap;
  }
  return Math.max(0, x);
}

/** The digits of a score in stable's counter, and what the layout is measured with. */
export const SCORE_DIGITS = 8;

/**
 * How many digits the skin's score counter pads a score to. Stable writes eight. lazer's counter
 * takes it from the scoring mode (`GameplayScoreCounter`: Standardised six, Classic eight), and
 * the score the engine gives a lazer play is the standardised one, so it is six; a classic-mode
 * score would be eight.
 */
export function scoreDigits(client: RulesClient): number {
  return client === 'lazer' ? 6 : SCORE_DIGITS;
}

/**
 * Formats the accuracy of the skin's counter: two decimals and a percent sign, written as the
 * play's client writes it (stable to the nearest hundredth, lazer rounded down).
 */
export function formatSkinAccuracy(accuracy: number, client: RulesClient): string {
  return `${formatAccuracy(accuracy, client)}%`;
}

/** Formats the score zero-padded to `digits` digits. */
export function formatScore(score: number, digits: number): string {
  return String(Math.max(0, Math.round(score))).padStart(digits, '0');
}
