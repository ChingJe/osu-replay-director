/**
 * Where the sets' thumbnails put their text for the font it is drawn in. A thumbnail is designed
 * as a browser sets it: a font's glyphs sit in a line box by the font's own ascent and descent,
 * where the renderer centres the glyphs it measured. A line of text is lifted by what the font
 * is off by, in sizes of the text; the font is the theme's (a text takes `Theme display`, `Theme
 * body` or `Theme numbers`), so a text's place is written as an expression that asks the theme for the font
 * (`match(theme.numbersFont, …)`), which is part of the format and survives a copy of the
 * style's JSON. A font that is not in a table is not off.
 */

import type { FontId, FontRole } from '../../../theme/theme.ts';

/**
 * How far, in sizes of the text, the renderer sets a font's glyphs below where a line box of the
 * same height holds them in a browser. The text is lifted by it so that the letters sit where the
 * design has them.
 */
export const GLYPH_DROP: Readonly<Record<FontId, number>> = {
  nunito: 0.08,
  'saira-semi-condensed': 0.012,
  outfit: 0,
  newsreader: 0.05,
  inter: 0,
  'jetbrains-mono': 0,
};

/**
 * How far up, in sizes of the title, a font's lines are raised so that the first one sits where a
 * browser sets it in a line box of 1.1 (the renderer puts the first line lower).
 */
export const TITLE_LIFT: Readonly<Record<FontId, number>> = {
  nunito: 0.14,
  newsreader: 0.17,
  outfit: 0,
  'saira-semi-condensed': 0,
  inter: 0,
  'jetbrains-mono': 0,
};

/** `value` as the operand of an expression. */
function operand(value: number | string): string {
  return typeof value === 'number' ? String(value) : `(${value})`;
}

/** The expression for the number `table` has for the theme's font of `role` (0 for any other). */
function liftOf(table: Readonly<Record<FontId, number>>, role: FontRole): string {
  const pairs = (Object.entries(table) as [FontId, number][])
    .filter(([, lift]) => lift !== 0)
    .map(([font, lift]) => `'${font}', ${lift}`);
  return `match(theme.${role}Font, ${pairs.join(', ')}, 0)`;
}

/**
 * The `y` of a line of text that sits in a box of its own height, written as if the font were not
 * off: lifted by the font's drop (in sizes of the text). `whole` says the line's place was written
 * in numbers, which are kept to a hundredth of a pixel (a place worked out from the options is
 * not).
 */
export function glyphY(
  role: FontRole,
  whole: boolean,
  y: number | string,
  size: number | string,
): string {
  const drop = liftOf(GLYPH_DROP, role);
  return whole
    ? `round(${operand(y)} * 100 - ${drop} * ${operand(size)} * 100) / 100`
    : `${operand(y)} - ${drop} * ${operand(size)}`;
}

/**
 * The `y` of a title whose top is at `y` before its font's lift: raised by the lift, and the
 * `maxHeight` its lines may run down to `bottom` with, which grows by what it is raised.
 */
export function titleY(
  role: FontRole,
  y: number,
  size: number,
  bottom: number,
): { y: string; maxHeight: string } {
  const top = `${y} - ${liftOf(TITLE_LIFT, role)} * ${size}`;
  return { y: top, maxHeight: `${bottom} - (${top})` };
}
