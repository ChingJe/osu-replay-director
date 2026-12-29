/**
 * Which styles come with a theme, and what happens to a clip's theme when its style changes.
 *
 * The sets of styles (`LOOK_IDS`) each have a built-in theme of their own, and a style of a set
 * is a built-in style whose id ends in the set's name, or in the set's name and the name of one of
 * its optional styles. When a clip is changed to a style of a
 * set and its theme has not been edited and is none of that set's, the theme becomes the set's, as
 * a one-time copy: the clip does not follow the style afterwards.
 */

import { sameData } from '../same-data.ts';
import { LOOK_IDS, LOOK_STYLE_VARIANTS, themeIdOfLook } from './looks.ts';
import type { LookId } from './looks.ts';
import { isThemeUnedited, withBuiltinTheme } from './theme-items.ts';
import { BUILTIN_THEMES } from './theme.ts';
import type { BuiltinThemeId, ComponentTheme } from './theme.ts';

/**
 * The set a built-in style belongs to is the last part of its id (`builtin:pp.arc`), or the part
 * before the name of one of the set's optional styles (`builtin:combo.arc-track`).
 */
const SET_STYLE = new RegExp(
  `^builtin:[A-Za-z][A-Za-z0-9]*\\.(${LOOK_IDS.join('|')})(?:-(?:${LOOK_STYLE_VARIANTS.join('|')}))?$`,
);

export const lookOfStyle = (styleId: string): LookId | null =>
  (SET_STYLE.exec(styleId)?.[1] as LookId | undefined) ?? null;

/**
 * The id of the built-in theme that comes with the style `styleId`; null for a style that comes
 * with none: the styles that are in no set (Classic, the skin's styles, the text, picture and video
 * styles…), those of installed packs (whatever their ids end in) and the unknown.
 */
export function themeOfStyle(styleId: string): BuiltinThemeId | null {
  const look = lookOfStyle(styleId);
  return look === null ? null : themeIdOfLook(look);
}

/**
 * The theme of a clip that is changed to the style `styleId`: a copy of the set's theme when the
 * style has one, `theme` is unedited (whole, `baseId` and all) and is no theme of that set, earlier
 * or present; else `theme` itself.
 */
export function themeAfterStyleChange(theme: ComponentTheme, styleId: string): ComponentTheme {
  const set = themeOfStyle(styleId);
  if (set === null || theme.baseId === set || theme.baseId === lookOfStyle(styleId)) return theme;
  return isThemeUnedited(theme) ? withBuiltinTheme(set) : theme;
}

/** An unedited earlier theme of a set as the set's present one; any other theme as it is. */
function presentTheme(theme: Readonly<ComponentTheme>): Readonly<ComponentTheme> {
  const look = LOOK_IDS.find((id) => id === theme.baseId);
  return look === undefined || themeIdOfLook(look) === look || !isThemeUnedited(theme)
    ? theme
    : BUILTIN_THEMES[themeIdOfLook(look)];
}

/**
 * Whether a project's theme counts as a layout preset's. One way only: an earlier theme a stored
 * project holds meets today's preset, not today's theme a preset stored with the earlier one.
 */
export function sameAsPreset(
  preset: Readonly<ComponentTheme>,
  project: Readonly<ComponentTheme>,
): boolean {
  return sameData(preset, project) || sameData(preset, presentTheme(project));
}
