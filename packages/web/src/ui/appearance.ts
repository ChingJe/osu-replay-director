/**
 * Applying the user's appearance (`Prefs.appearance`) to the page, and the changes the
 * appearance dialog makes to it. The stylesheets select on the root's attributes (see the
 * contract in `themes.ts`).
 */

import {
  APPEARANCE_ATTRIBUTES,
  BACKDROP_LIMITS,
  DEFAULT_BACKDROP,
} from '../prefs/appearance-prefs.ts';
import type {
  AppearanceSettings,
  BackdropSettings,
  DetailSide,
  ListStyle,
  ThemeId,
} from '../prefs/appearance-prefs.ts';

/** The part of an element that applying the appearance touches. */
interface AppearanceRoot {
  setAttribute(name: string, value: string): void;
  readonly style: { setProperty(name: string, value: string): void };
}

/** The backdrop settings of the theme in use. */
export function currentBackdrop(appearance: AppearanceSettings): BackdropSettings {
  return appearance.backdrop[appearance.theme];
}

/**
 * Sets the root's appearance attributes and `--backdrop-dim` (the dim of the theme in use,
 * 0–1). Applied at start-up and after every change, so the attributes are always present.
 */
export function applyAppearance(root: AppearanceRoot, appearance: AppearanceSettings): void {
  root.setAttribute(APPEARANCE_ATTRIBUTES.theme, appearance.theme);
  root.setAttribute(APPEARANCE_ATTRIBUTES.listStyle, appearance.listStyle);
  root.setAttribute(APPEARANCE_ATTRIBUTES.detailSide, appearance.detailSide);
  root.setAttribute(APPEARANCE_ATTRIBUTES.arc, appearance.arc ? 'on' : 'off');
  root.style.setProperty('--backdrop-dim', String(currentBackdrop(appearance).dim / 100));
}

function clamp(value: number, limits: { min: number; max: number }, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(limits.max, Math.max(limits.min, Math.round(value)));
}

/**
 * The appearance with the theme in use given other backdrop values (whole numbers within
 * `BACKDROP_LIMITS`); the other themes keep theirs.
 */
export function withBackdrop(
  appearance: AppearanceSettings,
  change: Partial<BackdropSettings>,
): AppearanceSettings {
  const theme = appearance.theme;
  const old = appearance.backdrop[theme];
  const backdrop: BackdropSettings = {
    blur: clamp(change.blur ?? old.blur, BACKDROP_LIMITS.blur, old.blur),
    dim: clamp(change.dim ?? old.dim, BACKDROP_LIMITS.dim, old.dim),
  };
  return { ...appearance, backdrop: { ...appearance.backdrop, [theme]: backdrop } };
}

/** The appearance with the theme in use back to its own backdrop values. */
export function withDefaultBackdrop(appearance: AppearanceSettings): AppearanceSettings {
  return withBackdrop(appearance, DEFAULT_BACKDROP[appearance.theme]);
}

/** The layout each theme was designed with (the list style, the detail side, the arc). */
const THEME_LAYOUTS: Readonly<
  Record<ThemeId, { listStyle: ListStyle; detailSide: DetailSide; arc: boolean }>
> = {
  a: { listStyle: 'banners', detailSide: 'left', arc: true },
  b: { listStyle: 'rows', detailSide: 'right', arc: true },
  c: { listStyle: 'grid', detailSide: 'right', arc: true },
};

/** The appearance with the layout options set to the ones the theme in use was designed with. */
export function withThemeLayout(appearance: AppearanceSettings): AppearanceSettings {
  return { ...appearance, ...THEME_LAYOUTS[appearance.theme] };
}
