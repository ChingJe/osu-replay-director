/**
 * The interface's appearance as the prefs remember it: the theme, the mode (dark, light or the
 * system's), the layout options (list
 * style, detail panel side, banner arc) and the page background's blur and dim per theme, their
 * defaults, and how they are read back from storage. What each choice looks like, and the
 * contract with the stylesheets, is in `ui/themes.ts`.
 */

import { optionOr } from './stored-values.ts';

export const THEME_IDS = ['a', 'b', 'c'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
const DEFAULT_THEME: ThemeId = 'c';

/**
 * Light or dark colours, chosen apart from the theme: each theme has both sets. `system` follows
 * the operating system's setting and is resolved to one of the other two before it reaches the
 * stylesheets.
 */
export const MODES = ['dark', 'light', 'system'] as const;
export type Mode = (typeof MODES)[number];
const DEFAULT_MODE: Mode = 'dark';

export const LIST_STYLES = ['rows', 'banners', 'grid'] as const;
export type ListStyle = (typeof LIST_STYLES)[number];
const DEFAULT_LIST_STYLE: ListStyle = 'banners';

export const DETAIL_SIDES = ['left', 'right'] as const;
export type DetailSide = (typeof DETAIL_SIDES)[number];
const DEFAULT_DETAIL_SIDE: DetailSide = 'left';

/** The root attributes that carry the choices (see the contract above). */
export const APPEARANCE_ATTRIBUTES = Object.freeze({
  theme: 'data-theme',
  /** `dark` or `light`: `system` is resolved (see `shownMode` in `ui/appearance.ts`). */
  mode: 'data-mode',
  listStyle: 'data-list-style',
  detailSide: 'data-detail-side',
  arc: 'data-arc',
} as const);

/** The page background's treatment under one theme. Whole numbers. */
export interface BackdropSettings {
  /**
   * Blur radius in CSS pixels as if applied to the full-size viewport, 0–60 (0 = sharp). The
   * implementation may downscale first and blur less; the look must match this radius.
   */
  readonly blur: number;
  /** How much the background is darkened, percent 0–90 (0 = not at all). */
  readonly dim: number;
}

export const BACKDROP_LIMITS = Object.freeze({
  blur: Object.freeze({ min: 0, max: 60 }),
  dim: Object.freeze({ min: 0, max: 90 }),
});

/** Each theme's own background treatment, until the user changes it. */
export const DEFAULT_BACKDROP: Readonly<Record<ThemeId, BackdropSettings>> = Object.freeze({
  a: Object.freeze({ blur: 20, dim: 25 }),
  b: Object.freeze({ blur: 36, dim: 45 }),
  c: Object.freeze({ blur: 28, dim: 62 }),
});

/** The look and layout the user chose; stored in the prefs. */
export interface AppearanceSettings {
  readonly theme: ThemeId;
  readonly mode: Mode;
  readonly listStyle: ListStyle;
  readonly detailSide: DetailSide;
  /**
   * The banner list curves like a carousel around the selected item (a decoration); only has
   * an effect with the `banners` list style. On by default.
   */
  readonly arc: boolean;
  /** Per theme, so that switching themes keeps each one's tuning. */
  readonly backdrop: Readonly<Record<ThemeId, BackdropSettings>>;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = Object.freeze({
  theme: DEFAULT_THEME,
  mode: DEFAULT_MODE,
  listStyle: DEFAULT_LIST_STYLE,
  detailSide: DEFAULT_DETAIL_SIDE,
  arc: true,
  backdrop: DEFAULT_BACKDROP,
});

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** A stored whole number within `limits`, rounded and clamped; `fallback` for a non-number. */
function level(value: unknown, limits: { min: number; max: number }, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(limits.max, Math.max(limits.min, Math.round(value)));
}

/**
 * The appearance from stored data (`Prefs.appearance`). Each field that is missing or malformed takes its default; blur and dim are
 * rounded and clamped to {@link BACKDROP_LIMITS}.
 */
export function parseAppearance(value: unknown): AppearanceSettings {
  const source = record(value);
  const storedBackdrop = record(source.backdrop);
  const backdrop = {} as Record<ThemeId, BackdropSettings>;
  for (const theme of THEME_IDS) {
    const stored = record(storedBackdrop[theme]);
    const fallback = DEFAULT_BACKDROP[theme];
    backdrop[theme] = {
      blur: level(stored.blur, BACKDROP_LIMITS.blur, fallback.blur),
      dim: level(stored.dim, BACKDROP_LIMITS.dim, fallback.dim),
    };
  }
  return {
    theme: optionOr(THEME_IDS, source.theme, DEFAULT_APPEARANCE.theme),
    mode: optionOr(MODES, source.mode, DEFAULT_APPEARANCE.mode),
    listStyle: optionOr(LIST_STYLES, source.listStyle, DEFAULT_APPEARANCE.listStyle),
    detailSide: optionOr(DETAIL_SIDES, source.detailSide, DEFAULT_APPEARANCE.detailSide),
    arc: typeof source.arc === 'boolean' ? source.arc : DEFAULT_APPEARANCE.arc,
    backdrop,
  };
}
