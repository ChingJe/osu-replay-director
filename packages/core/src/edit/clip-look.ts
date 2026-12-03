/**
 * What a clip with a style is drawn by, as a value (an element clip's or a card's): the key clips
 * are compared and drawn by.
 */

import type { StyledType } from '../styles/element-types.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { PlayerOverrides } from '../styles/player-overrides.ts';

/** What a styled clip is drawn by: its type (an element's, or a card's scene), style and options. */
export interface StyledLook {
  type: StyledType;
  styleId: string;
  options: OptionValues;
  /** The player values it shows in place of the data's; they are part of what is drawn. */
  player?: PlayerOverrides | undefined;
}

/**
 * The key of a clip's style and options alone (keys in order, so the order they were written in
 * does not matter): what a layout preset keeps of a clip's look and what is compared with it.
 */
export function styleKey(clip: Readonly<Pick<StyledLook, 'type' | 'styleId' | 'options'>>): string {
  const options = Object.keys(clip.options)
    .sort()
    .map((key) => [key, clip.options[key]]);
  return JSON.stringify([clip.type, clip.styleId, options]);
}

/**
 * The look of a clip as a string: its type, its style, its options and the player values it shows.
 * Clips with the same key are drawn by one part. A card's type is its scene's name
 * (`playerCard`...), which no element type shares, so the key of a card never equals an element's.
 * A clip with no player values has the key it had before they existed.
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
