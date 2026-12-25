/**
 * What a background clip's dimming (0–1), blur (reference pixels) and cursor following (a share of
 * the picture's width and height) may be.
 */
export const BACKGROUND_LIMITS = Object.freeze({
  dim: { min: 0, max: 1 },
  blur: { min: 0, max: 100 },
  follow: { min: 0, max: 0.1 },
});
