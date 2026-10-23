/** Layout of text made of skin font sprites (`default-0`, `score-comma`, ...). */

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

const SCORE_DIGITS = 8;

/**
 * Formats the accuracy as stable's HUD does: two decimals and a percent sign, rounded to the
 * nearest hundredth (stable formats the value as `0.00`, so 99.996% shows as 100.00%). This is
 * the skin's counter, so it follows stable on purpose; the app's own text rounds down as
 * osu!lazer does (`formatAccuracyFloor` in core).
 */
export function formatAccuracy(accuracy: number): string {
  return `${(Math.min(1, Math.max(0, accuracy)) * 100).toFixed(2)}%`;
}

/** Formats the score zero-padded to eight digits. */
export function formatScore(score: number): string {
  return String(Math.max(0, Math.round(score))).padStart(SCORE_DIGITS, '0');
}
