/**
 * The typeface of the HUD widgets: Inter (SIL Open Font License 1.1, see
 * `assets/fonts/Inter-LICENSE.txt`), shipped with the application so that
 * the HUD looks the same on every computer. Its digits are tabular by
 * default, so numbers do not jitter as they change; canvas text (which
 * PixiJS draws with) cannot turn font features on.
 */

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

let loading: Promise<void> | null = null;

/**
 * Loads the font into the page, once. The playback waits for it: text drawn
 * before would fall back to another font.
 */
export function loadHudFont(): Promise<void> {
  loading ??= (async () => {
    const face = new FontFace(HUD_FONT_FAMILY, `url(${interUrl})`, {
      weight: '100 900',
      style: 'normal',
    });
    await face.load();
    document.fonts.add(face);
  })().catch((error: unknown) => {
    // Let the next playback try again.
    loading = null;
    throw error;
  });
  return loading;
}
