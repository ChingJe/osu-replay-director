/**
 * What a clip with a style is drawn by, as a value (an element clip's or a card's): the key clips
 * are compared and drawn by.
 */

import type { StyledType } from '../styles/element-types.ts';
import type { OptionValues } from '../styles/option-schema.ts';

/** What a styled clip is drawn by: its type (an element's, or a card's scene), style and options. */
export interface StyledLook {
  type: StyledType;
  styleId: string;
  options: OptionValues;
}

/**
 * The look of a clip as a string: its type, its style and its options (keys in order, so the order
 * they were written in does not matter). Clips with the same key are drawn by one part, and
 * layout presets and the project are compared by it. A card's type is its scene's name
 * (`playerCard`...), which no element type shares, so the key of a card never equals an element's.
 */
export function lookKey(clip: Readonly<StyledLook>): string {
  const options = Object.keys(clip.options)
    .sort()
    .map((key) => [key, clip.options[key]]);
  return JSON.stringify([clip.type, clip.styleId, options]);
}
