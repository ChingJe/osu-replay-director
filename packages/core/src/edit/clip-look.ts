/**
 * What a clip with a style is drawn by, as a value (an element clip's or a card's): the key clips
 * are compared and drawn by.
 */

import type { StyledType } from '../styles/element-types.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { PlayerOverrides } from '../styles/player-overrides.ts';
import type { ComponentTheme } from '../theme/theme.ts';

/**
 * What a styled clip is drawn by: its type (an element's, or a card's scene), style, options and
 * component theme.
 */
export interface StyledLook {
  type: StyledType;
  styleId: string;
  options: OptionValues;
  /** The component theme it is drawn with; a clip with another theme is another look. */
  theme: Readonly<ComponentTheme>;
  /** The player values it shows in place of the data's; they are part of what is drawn. */
  player?: PlayerOverrides | undefined;
}

/**
 * The themes' keys by theme object. The key is long, so it is made once for each theme object.
 * That is only right while a theme object is never changed in place: every edit gives the clip a
 * new theme (a copy with the change), as `setAccent` does. Code that changed a theme's field would
 * leave the key of the look stale and the clips drawn as they were.
 */
const THEME_KEYS = new WeakMap<object, string>();

/** `value` as JSON with the fields of every object in order of their names. */
function sortedJson(value: unknown): string {
  return JSON.stringify(value, (_key, field: unknown) =>
    typeof field === 'object' && field !== null && !Array.isArray(field)
      ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : field,
  );
}

/** A theme as a string (the order its fields were written in does not matter). */
function themeKey(theme: Readonly<ComponentTheme>): string {
  let key = THEME_KEYS.get(theme);
  if (key === undefined) {
    key = sortedJson(theme);
    THEME_KEYS.set(theme, key);
  }
  return key;
}

/**
 * The key of a clip's style, options and theme alone (option keys in order, so the order they
 * were written in does not matter): what a layout preset keeps of a clip's look and what is
 * compared with it.
 */
export function styleKey(
  clip: Readonly<Pick<StyledLook, 'type' | 'styleId' | 'options' | 'theme'>>,
): string {
  const options = Object.keys(clip.options)
    .sort()
    .map((key) => [key, clip.options[key]]);
  return `${JSON.stringify([clip.type, clip.styleId, options]).slice(0, -1)},${themeKey(clip.theme)}]`;
}

/**
 * The look of a clip as a string: its type, its style, its options, its theme and the player values it shows.
 * Clips with the same key are drawn by one part. A card's type is its scene's name
 * (`playerCard`...), which no element type shares, so the key of a card never equals an element's.
 * A clip with no player values has no part for them in its key.
 */
export function lookKey(clip: Readonly<StyledLook>): string {
  const key = styleKey(clip);
  return clip.player === undefined ? key : `${key.slice(0, -1)},${playerKey(clip.player)}]`;
}

/** The player values as a string, their fields in a fixed order. */
function playerKey(player: Readonly<PlayerOverrides>): string {
  return JSON.stringify(
    Object.keys(player)
      .sort()
      .map((field) => [field, player[field as keyof PlayerOverrides]]),
  );
}
