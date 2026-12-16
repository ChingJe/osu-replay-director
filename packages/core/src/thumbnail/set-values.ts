/**
 * What a thumbnail of one of the `LEGACY_THUMBNAIL_LOOKS` was drawn
 * with before those styles read the thumbnail's theme for their text and plate colours and their
 * fonts: each set drew with the values of its own built-in theme, and only the accent followed
 * the thumbnail's theme. A thumbnail that an earlier version stored carries a theme that these
 * values were never taken from, so reading it as it is would draw it in other fonts and colours.
 * This writes them into the theme, once, as the file is read, so that the thumbnail looks as it
 * did and, from then on, is drawn from its theme alone (the format notes call it the upgrade's
 * step of the thumbnails' theme).
 *
 * The same writing is done wherever an old thumbnail's theme is put into a thumbnail: the upgrade
 * of a project and of a layout preset, the theme part an old layout preset leaves to paste in,
 * and the classic theme that follows the accent of the settings.
 */

import { copyData, isPlainObject } from '../field-checks.ts';
import { classicThemeWithAccent, BUILTIN_THEME_IDS, BUILTIN_THEMES } from '../theme/theme.ts';
import type { ComponentTheme, FontRole } from '../theme/theme.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import type { LookId } from '../theme/looks.ts';
import { isThemeUnedited } from '../theme/theme-items.ts';

/**
 * The looks whose thumbnails were drawn before thumbnails read their theme: the only ones a
 * stored thumbnail can need the values of. The list is fixed; a look added later is not in it.
 */
export const LEGACY_THUMBNAIL_LOOKS = [
  'arc',
  'block',
  'hairline',
  'arcade',
] as const satisfies readonly LookId[];

/** The built-in styles of those looks' thumbnails: `builtin:thumbnail.arc`… */
const SET_THUMBNAIL = new RegExp(`^builtin:thumbnail\\.(${LEGACY_THUMBNAIL_LOOKS.join('|')})$`);

/** The colours of the theme a thumbnail's `Accent` option may name besides the accent itself. */
const ROLES_WITH_VALUES = ['text', 'muted', 'surface'] as const;

type SetId = (typeof LEGACY_THUMBNAIL_LOOKS)[number];

/** The set of the thumbnail style `styleId`; null for any other style. */
function setOf(styleId: unknown): SetId | null {
  const found = typeof styleId === 'string' ? SET_THUMBNAIL.exec(styleId) : null;
  return found === null ? null : (found[1] as SetId);
}

/** `theme` as a theme, or null when it is not one (a file that was edited by hand). */
function validTheme(theme: unknown): ComponentTheme | null {
  try {
    checkComponentTheme(theme, 'theme');
    return theme as ComponentTheme;
  } catch {
    return null;
  }
}

/**
 * A copy of `theme` with the three colours and the three fonts of the built-in theme of `set`.
 * Its `baseId` is that of the built-in theme it comes to be in every item, else it is as it was.
 */
function withSetValues(theme: Readonly<ComponentTheme>, set: SetId): ComponentTheme {
  const own = BUILTIN_THEMES[set];
  const next = copyData(theme) as ComponentTheme;
  for (const key of ROLES_WITH_VALUES) next.colours[key] = own.colours[key];
  for (const role of Object.keys(own.fonts) as FontRole[]) next.fonts[role] = own.fonts[role];
  const same = BUILTIN_THEME_IDS.find((id) => isThemeUnedited({ ...next, baseId: id }));
  if (same !== undefined) next.baseId = same;
  return next;
}

/** `colour` (`#rrggbb`) as a fixed colour with `alpha` (0 to 1) as its opacity: `#rrggbbaa`, or `#rrggbb` when opaque. */
function withOpacity(colour: string, alpha: number): string {
  if (alpha >= 1) return colour;
  return `${colour}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`;
}

/**
 * The thumbnail `thumbnail` (as stored: a style, its options and a theme) written with the values
 * its style drew with, if its style is one of the legacy looks' and it has a theme that is one: the
 * theme takes the set's text, muted and surface colours and fonts, and an `Accent` option that
 * names one of those three colours of the old theme is kept as that colour (a colour of its own, with
 * the surface's opacity for the surface),
 * so that it is the colour it was. Any other thumbnail, and any that is not shaped as expected,
 * is the very value that was given.
 */
export function thumbnailWithSetValues<T>(thumbnail: T): T {
  if (!isPlainObject(thumbnail)) return thumbnail;
  const set = setOf(thumbnail.styleId);
  const theme = validTheme(thumbnail.theme);
  if (set === null || theme === null) return thumbnail;
  const next = withSetValues(theme, set);
  const result: Record<string, unknown> = { ...thumbnail, theme: next };
  const { options } = thumbnail;
  if (isPlainObject(options)) {
    const role = ROLES_WITH_VALUES.find((key) => key === options.accent);
    if (role !== undefined && next.colours[role] !== theme.colours[role]) {
      // The surface was drawn with its opacity, so the colour kept has it too.
      const alpha = role === 'surface' ? theme.colours.surfaceAlpha : 1;
      result.options = { ...options, accent: withOpacity(theme.colours[role], alpha) };
    }
  }
  return result as T;
}

/**
 * The classic theme in `accent` as a thumbnail of the style `styleId` has it (see
 * `thumbnailWithSetValues`): the classic theme itself for a style that is not one of the sets.
 */
export function classicThemeForThumbnail(accent: string, styleId: string): ComponentTheme {
  const set = setOf(styleId);
  const classic = classicThemeWithAccent(accent);
  return set === null ? classic : withSetValues(classic, set);
}
