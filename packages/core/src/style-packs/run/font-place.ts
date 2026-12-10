/**
 * Where a built-in text sits for the font it is drawn in. A thumbnail's text takes its font from
 * the theme (`theme.numbers`), so a line of it that must sit where a design has it in a browser,
 * which sets a font's glyphs by the font's own ascent and descent where the renderer centres the
 * glyphs it measured, has to be moved by an amount that depends on the font. That is known when a
 * frame is worked out, not when the pack is written, so the pack's text carries a function that
 * answers for a font.
 *
 * The function hangs on the node under a symbol, not under a property: it is not part of the
 * format a pack is written in (it is not in the catalogue or the schema, a pack read from a file
 * cannot have it, and a copy of the pack's JSON does not carry it), and only the application's
 * own packs, written in code, can have it.
 */

import type { FontId } from '../../theme/theme.ts';
import type { StyleNode } from '../types.ts';

/** What a text is placed by: where it is written to be and how large it is. */
export interface FontPlaceInput {
  readonly y: number;
  readonly size: number;
}

/** What the font changes: the text's `y`, and its `maxHeight` when that follows from where it is. */
export interface FontPlaced {
  readonly y: number;
  readonly maxHeight?: number;
}

/**
 * Where a text is for the font it is drawn in (`font` is null for a font that is not one of the
 * shipped ones, which a pack's own font is).
 */
export type FontPlace = (font: FontId | null, input: FontPlaceInput) => FontPlaced;

const FONT_PLACE = Symbol('fontPlace');

/** `node` carrying `place`, which moves it to where it belongs for the font it is drawn in. */
export function withFontPlace(node: StyleNode, place: FontPlace): StyleNode {
  return Object.assign(node, { [FONT_PLACE]: place });
}

/** The place `node` carries, if any. */
export function fontPlaceOf(node: StyleNode): FontPlace | null {
  const place = (node as unknown as Record<symbol, FontPlace | undefined>)[FONT_PLACE];
  return place ?? null;
}
