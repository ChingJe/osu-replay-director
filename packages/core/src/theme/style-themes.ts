/**
 * Which styles come with a theme, and what happens to a clip's theme when its style changes.
 *
 * The sets of styles (`LOOK_IDS`) each have a built-in theme of their
 * own, and a style of a set is a built-in style whose id ends in the set's name. When a clip is
 * changed to a style of a set and its theme has not been edited, the theme becomes the set's, as a
 * one-time copy: the clip does not follow the style afterwards.
 */

import { LOOK_IDS } from './looks.ts';
import { isThemeUnedited, withBuiltinTheme } from './theme-items.ts';
import type { BuiltinThemeId, ComponentTheme } from './theme.ts';

/** The set a built-in style belongs to is the last part of its id: `builtin:pp.arc`. */
const SET_STYLE = new RegExp(`^builtin:[A-Za-z][A-Za-z0-9]*\\.(${LOOK_IDS.join('|')})$`);

/**
 * The id of the built-in theme that comes with the style `styleId`; null for a style that comes
 * with none: the styles that are in no set (Classic, the skin's styles, the text, picture and video
 * styles…), those of installed packs (whatever their ids end in) and the unknown.
 */
export function themeOfStyle(styleId: string): BuiltinThemeId | null {
  const found = SET_STYLE.exec(styleId);
  return found === null ? null : (found[1] as BuiltinThemeId);
}

/**
 * The theme of a clip that is changed to the style `styleId`: a copy of the set's theme when the
 * style has one and `theme` is unedited (whole, `baseId` and all), else `theme` itself.
 */
export function themeAfterStyleChange(theme: ComponentTheme, styleId: string): ComponentTheme {
  const set = themeOfStyle(styleId);
  return set !== null && isThemeUnedited(theme) ? withBuiltinTheme(set) : theme;
}
