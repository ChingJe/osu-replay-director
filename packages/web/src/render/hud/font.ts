/**
 * The typeface of the HUD widgets: Inter (SIL Open Font License 1.1, see
 * `assets/fonts/Inter-LICENSE.txt`), shipped with the application so that
 * the HUD looks the same on every computer. Its digits are tabular by
 * default, so numbers do not jitter as they change; canvas text (which
 * PixiJS draws with) cannot turn font features on.
 */

import type { FontId } from '@ord/core';
import interUrl from '../../assets/fonts/InterVariable.woff2?url';

/** The family name the widgets' text uses. */
export const HUD_FONT_FAMILY = 'Inter';

/**
 * Inter's measures in ems: the ascent and descent of a line (its baseline)
 * and the advance of every digit, the same at every weight. Text can be
 * laid out with them without measuring it.
 */
export const HUD_FONT_METRICS = {
  ascent: 0.96875,
  descent: 0.2421875,
  digitAdvance: 0.64453125,
} as const;

/**
 * The CSS families of the fonts a component theme can name, all shipped with the application
 * (Outfit and Saira Semi Condensed are declared in `fonts.css`).
 */
const VIDEO_FONT_FAMILIES: Readonly<Record<FontId, string>> = {
  inter: HUD_FONT_FAMILY,
  outfit: 'Outfit',
  'saira-semi-condensed': 'Saira Semi Condensed',
};

/** The font list of text in the theme's font `id`: the font, then Inter in its place. */
export function videoFontFamily(id: FontId): string[] {
  return [VIDEO_FONT_FAMILIES[id], HUD_FONT_FAMILY, 'sans-serif'];
}

/** The families of the other shipped fonts, declared by the page's style sheet (`fonts.css`). */
const OTHER_FAMILIES: ReadonlySet<string> = new Set(
  Object.values(VIDEO_FONT_FAMILIES).filter((family) => family !== HUD_FONT_FAMILY),
);

/**
 * Loads every face the page declares of the other shipped fonts: each weight and each subset
 * (Latin and Latin Extended). A browser loads a face only once text needs it, so a name with a
 * character of another subset would first be drawn in the fallback font and later in the font
 * itself; loading them all before anything is drawn makes every frame the same.
 */
async function loadOtherFaces(): Promise<void> {
  const faces = [...document.fonts].filter((face) =>
    OTHER_FAMILIES.has(face.family.replace(/^["']|["']$/g, '')),
  );
  const results = await Promise.allSettled(faces.map((face) => face.load()));
  for (const result of results) {
    // A page without the style sheet has none; one that fails draws Inter in its place.
    if (result.status === 'rejected') console.warn('A font face did not load:', result.reason);
  }
}

let loading: Promise<void> | null = null;

/**
 * Loads the font into the page, once, with the other shipped fonts a theme can name. The
 * playback waits for it: text drawn before would fall back to another font.
 */
export function loadHudFont(): Promise<void> {
  loading ??= (async () => {
    const face = new FontFace(HUD_FONT_FAMILY, `url(${interUrl})`, {
      weight: '100 900',
      style: 'normal',
    });
    await face.load();
    document.fonts.add(face);
    await loadOtherFaces();
  })().catch((error: unknown) => {
    // Let the next playback try again.
    loading = null;
    throw error;
  });
  return loading;
}
