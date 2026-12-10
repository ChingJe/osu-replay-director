/**
 * Where the sets' thumbnails put their text for the font it is drawn in. A thumbnail is designed
 * as a browser sets it: a font's glyphs sit in a line box by the font's own ascent and descent,
 * where the renderer centres the glyphs it measured. A line of text is lifted by what the font
 * is off by, in sizes of the text; the font is the theme's (a text takes `Theme display`, `Theme
 * body` or `Theme numbers`), so the numbers are found when the frame is worked out (see
 * `run/font-place.ts`). A font that is not in a table is not off.
 */

import type { FontId } from '../../../theme/theme.ts';
import type { FontPlace } from '../../run/font-place.ts';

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
};

/**
 * The place of a line of text that sits in a box of its own height, written as if the font were
 * not off: it is lifted by the font's drop. `whole` says the line's place was written in
 * numbers, which are kept to a hundredth of a pixel (a place worked out from the options is not).
 */
export function glyphPlace(whole: boolean): FontPlace {
  return (font, { y, size }) => {
    const drop = font === null ? 0 : GLYPH_DROP[font];
    if (drop === 0) return { y };
    return { y: whole ? Math.round(y * 100 - drop * size * 100) / 100 : y - drop * size };
  };
}

/**
 * The place of a title whose top is at `y` before its font's lift: raised by the lift, and its
 * lines may run down to `bottom`, so the room it has grows by what it is raised.
 */
export function titlePlace(bottom: number): FontPlace {
  return (font, { y, size }) => {
    const top = y - (font === null ? 0 : TITLE_LIFT[font]) * size;
    return { y: top, maxHeight: bottom - top };
  };
}
