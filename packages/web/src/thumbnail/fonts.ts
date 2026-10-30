/**
 * The fonts of thumbnail text, all shipped with the application (SIL Open Font License 1.1):
 * `sans` is Inter (as the widgets), `condensed` Saira Semi Condensed and `rounded` Nunito, the
 * last two declared in `fonts.css` under families of their own. Every face is loaded before a
 * thumbnail is drawn: a face the browser loads only once text needs it would draw the first
 * export in a fallback font. Scripts the faces lack (Chinese, Japanese, Korean…) are drawn in
 * the system's fonts, which differ from one computer to another.
 */

import type { ThumbnailFont, ThumbnailWeight } from '@ord/core';
import { HUD_FONT_FAMILY, loadHudFont } from '../render/hud/font.ts';

const FAMILIES: Readonly<Record<ThumbnailFont, string>> = {
  sans: HUD_FONT_FAMILY,
  condensed: 'Thumbnail Condensed',
  rounded: 'Thumbnail Rounded',
};

/** The CSS font of thumbnail text in `font`, `weight` and `size` (pixels of the canvas). */
export function thumbnailFont(
  font: ThumbnailFont,
  weight: ThumbnailWeight,
  size: number,
  italic = false,
): string {
  const family = FAMILIES[font];
  return `${italic ? 'italic ' : ''}${weight} ${size}px "${family}", "${HUD_FONT_FAMILY}", sans-serif`;
}

/** The family of `font`, as a CSS `font-family` (for text typed in place on the canvas). */
export function thumbnailFamily(font: ThumbnailFont): string {
  return `"${FAMILIES[font]}", "${HUD_FONT_FAMILY}", sans-serif`;
}

let loading: Promise<void> | null = null;

/** Loads every face of the thumbnail fonts, once (a failed load is tried again next time). */
export function loadThumbnailFonts(): Promise<void> {
  loading ??= (async () => {
    await loadHudFont();
    const own = new Set([FAMILIES.condensed, FAMILIES.rounded]);
    const faces = [...document.fonts].filter((face) =>
      own.has(face.family.replace(/^["']|["']$/g, '')),
    );
    await Promise.all(faces.map((face) => face.load()));
  })().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}
