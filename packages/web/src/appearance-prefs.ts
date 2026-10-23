/**
 * The interface's appearance as the prefs remember it: the theme, the layout options (list
 * style, detail panel side, banner arc) and the page background's blur and dim per theme, their
 * defaults, and how they are read back from storage. What each choice looks like, and the
 * contract with the stylesheets, is in `ui/themes.ts`.
 */
export const THEME_IDS = ['a', 'b', 'c'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = 'c';

export const LIST_STYLES = ['rows', 'banners', 'grid'] as const;
export type ListStyle = (typeof LIST_STYLES)[number];
export const DEFAULT_LIST_STYLE: ListStyle = 'banners';

export const DETAIL_SIDES = ['left', 'right'] as const;
export type DetailSide = (typeof DETAIL_SIDES)[number];
export const DEFAULT_DETAIL_SIDE: DetailSide = 'left';

/** The root attributes that carry the choices (see the contract above). */
export const APPEARANCE_ATTRIBUTES = Object.freeze({
  theme: 'data-theme',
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

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return (options as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

/** A stored whole number within `limits`, rounded and clamped; `fallback` for a non-number. */
function level(value: unknown, limits: { min: number; max: number }, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(limits.max, Math.max(limits.min, Math.round(value)));
}

/**
 * The appearance from stored data (`Prefs.appearance`); absent in prefs saved before themes
 * existed. Each field that is missing or malformed takes its default; blur and dim are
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
    theme: oneOf(THEME_IDS, source.theme, DEFAULT_APPEARANCE.theme),
    listStyle: oneOf(LIST_STYLES, source.listStyle, DEFAULT_APPEARANCE.listStyle),
    detailSide: oneOf(DETAIL_SIDES, source.detailSide, DEFAULT_APPEARANCE.detailSide),
    arc: typeof source.arc === 'boolean' ? source.arc : DEFAULT_APPEARANCE.arc,
    backdrop,
  };
}
