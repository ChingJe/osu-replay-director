/**
 * The interface themes and layout options, and the contract between them and the stylesheets.
 *
 * Two independent layers, freely combined:
 * - a **theme** changes only the look (colours, fonts, radii, shadows, shear, selection and
 *   hover effects, motion): A (close to osu!lazer), B (a richer tool look; the default) and C
 *   (a director's monitor). All are dark.
 * - **layout options** change the arrangement: the list style (compact rows with a thumbnail,
 *   background banners, or a thumbnail grid), the side of the detail panel, and the arc of the
 *   banner list. The three list styles share the same data, virtual scrolling and keyboard
 *   handling; only how an item is drawn differs.
 *
 * Contract with the stylesheets:
 * - The choices are attributes of the document's root element (`<html>`), named in
 *   {@link APPEARANCE_ATTRIBUTES}: `data-theme="a|b|c"`, `data-list-style="rows|banners|grid"`,
 *   `data-detail-side="left|right"` and `data-arc="on|off"`. They are always present once the
 *   page has started; stylesheets select on them (`:root[data-theme='a'] { ... }`,
 *   `:root[data-list-style='grid'] .library-list { ... }`).
 * - `ui/tokens.css` keeps defining every token on `:root`; its values are the fallback.
 * - Each theme has one block `:root[data-theme='<id>'] { ... }` that defines every token of
 *   {@link THEME_TOKENS} (both kinds). Components refer only to tokens, so their rules are the
 *   same for every theme; a theme's own decorations (theme C's frame corners, theme A's shear)
 *   are extra rules under its selector, kept few.
 * - Under `prefers-reduced-motion: reduce` every duration token is 0ms whatever the theme
 *   (the media query in `tokens.css` must out-rank the theme blocks).
 * - Text keeps WCAG AA contrast (4.5:1) on its surfaces in every theme.
 * - The page background (the selected beatmap's background, blurred and dimmed) is drawn by
 *   script into a downscaled canvas, not with `backdrop-filter`; its blur and dim are user
 *   settings per theme ({@link BackdropSettings}). The dim reaches CSS as `--backdrop-dim`
 *   (0–1) on the root.
 */

export const THEME_IDS = ['a', 'b', 'c'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = 'b';

export const LIST_STYLES = ['rows', 'banners', 'grid'] as const;
export type ListStyle = (typeof LIST_STYLES)[number];
export const DEFAULT_LIST_STYLE: ListStyle = 'rows';

export const DETAIL_SIDES = ['left', 'right'] as const;
export type DetailSide = (typeof DETAIL_SIDES)[number];
export const DEFAULT_DETAIL_SIDE: DetailSide = 'right';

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

/**
 * A CSS custom property every theme block defines. `existing` tokens are already in
 * `tokens.css` (the theme gives them its own values); `theme` tokens are new with the themes
 * (`tokens.css` gets a fallback value for each as well).
 */
export interface ThemeToken {
  readonly name: `--${string}`;
  readonly kind: 'existing' | 'theme';
  /** What it is for, and its unit or CSS type. */
  readonly role: string;
}

/** Every token a theme must define. */
export const THEME_TOKENS: readonly ThemeToken[] = Object.freeze([
  // Surfaces, borders and text (colours).
  { name: '--color-bg', kind: 'existing', role: 'Page background behind everything' },
  { name: '--color-field', kind: 'existing', role: 'Inputs and wells' },
  { name: '--color-surface-1', kind: 'existing', role: 'Lowest raised surface' },
  { name: '--color-surface-2', kind: 'existing', role: 'Raised surface' },
  { name: '--color-surface-3', kind: 'existing', role: 'Higher surface, hovered controls' },
  { name: '--color-surface-4', kind: 'existing', role: 'Highest surface, pressed controls' },
  { name: '--color-border-subtle', kind: 'existing', role: 'Dividers' },
  { name: '--color-border', kind: 'existing', role: 'Control borders' },
  { name: '--color-border-strong', kind: 'existing', role: 'Emphasised borders' },
  { name: '--color-text', kind: 'existing', role: 'Primary text' },
  { name: '--color-text-2', kind: 'existing', role: 'Secondary text' },
  { name: '--color-text-3', kind: 'existing', role: 'Tertiary text (still AA on surfaces)' },
  // Accent.
  { name: '--color-accent', kind: 'existing', role: 'Accent for text, icons and outlines' },
  { name: '--color-accent-hover', kind: 'existing', role: 'Accent when hovered' },
  { name: '--color-accent-fill', kind: 'existing', role: 'Primary button fill' },
  { name: '--color-accent-fill-hover', kind: 'existing', role: 'Primary button fill, hovered' },
  { name: '--color-accent-fill-active', kind: 'existing', role: 'Primary button fill, pressed' },
  { name: '--color-accent-soft', kind: 'existing', role: 'Translucent accent background' },
  { name: '--color-accent-soft-hover', kind: 'existing', role: 'The same, hovered' },
  { name: '--color-accent-border', kind: 'existing', role: 'Accent border' },
  { name: '--color-focus', kind: 'existing', role: 'Keyboard focus outline' },
  { name: '--focus-ring', kind: 'existing', role: 'Keyboard focus ring (box-shadow)' },
  // Timeline.
  { name: '--color-timeline-track', kind: 'existing', role: 'Timeline track' },
  { name: '--color-timeline-played', kind: 'existing', role: 'Played part of the timeline' },
  // Shape.
  { name: '--radius-control', kind: 'theme', role: 'Corner radius of buttons and inputs (px)' },
  { name: '--radius-panel', kind: 'theme', role: 'Corner radius of panels, rows, cards (px)' },
  {
    name: '--shear',
    kind: 'theme',
    role: 'Skew of sheared buttons and rows (angle; 0deg for none). Content is unskewed by the negated angle',
  },
  // Type.
  {
    name: '--font-display',
    kind: 'theme',
    role: 'Font stack of titles (an open-source display face), ending in var(--font-ui)',
  },
  // Panels over the page background.
  { name: '--color-glass', kind: 'theme', role: 'Translucent panel background over the backdrop' },
  { name: '--shadow-panel', kind: 'theme', role: 'Shadow of panels (box-shadow; none allowed)' },
  // Lists and selection.
  { name: '--color-row', kind: 'theme', role: 'Background of a list row (may be transparent)' },
  { name: '--color-selection', kind: 'theme', role: 'Background of the selected item' },
  {
    name: '--selection-ring',
    kind: 'theme',
    role: 'Outline or glow of the selected item (box-shadow)',
  },
  { name: '--color-hover-layer', kind: 'theme', role: 'Layer drawn over a hovered item' },
  { name: '--hover-blend', kind: 'theme', role: 'mix-blend-mode of the hover layer' },
  // Motion.
  { name: '--duration-hover-in', kind: 'theme', role: 'Hover fade-in (time)' },
  { name: '--duration-hover-out', kind: 'theme', role: 'Hover fade-out (time)' },
  { name: '--duration-emphasis', kind: 'theme', role: 'Selection and panel transitions (time)' },
  { name: '--ease-emphasis', kind: 'theme', role: 'Their easing (timing function)' },
  // Banner list.
  {
    name: '--banner-bleed',
    kind: 'theme',
    role: 'How far banners extend past the list edge (px; 0 for none)',
  },
  { name: '--banner-offset', kind: 'theme', role: 'Inset of unselected banners (px)' },
  {
    name: '--banner-gap',
    kind: 'theme',
    role: 'Space between banners (px; negative overlaps them)',
  },
] as const satisfies readonly ThemeToken[]);
