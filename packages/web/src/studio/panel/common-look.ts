/**
 * What several clips with a look selected together (element clips, or cards) have in common, for
 * the Inspector's Style section: their type (an element's type, or a card's scene; none when they
 * differ), their style (none when they differ: the picker then has no
 * selected tile) and, when the style is the same, each option's value or that it differs.
 */

import type { OptionValue, OptionValues } from '@ord/core';
import type { StyledLook } from '@ord/core/edit';
import type { StyledType } from '@ord/core';

export interface CommonLook {
  /** The type all the clips are of; null when they are not all of one type (no Style is shown). */
  readonly type: StyledType | null;
  /** The style all the clips are drawn in; null when they differ (nothing is selected in the picker). */
  readonly styleId: string | null;
  /** The value of each option that all the clips have the same (empty when the styles differ). */
  readonly options: OptionValues;
  /** The options whose values differ between the clips: their fields show blank. */
  readonly mixed: ReadonlySet<string>;
}

/**
 * The common look of `clips`. `defaults(styleId)` gives the option values of a style left as they
 * are (an option a clip does not store has its default); null for a style it does not know, whose
 * options are then not looked at.
 */
export function commonLook(
  clips: readonly StyledLook[],
  defaults: (styleId: string) => OptionValues | null,
): CommonLook {
  const first = clips[0];
  if (first === undefined) return { type: null, styleId: null, options: {}, mixed: new Set() };
  const type = clips.every((clip) => clip.type === first.type) ? first.type : null;
  const styleId =
    type !== null && clips.every((clip) => clip.styleId === first.styleId) ? first.styleId : null;
  if (styleId === null) return { type, styleId, options: {}, mixed: new Set() };
  const base = defaults(styleId) ?? {};
  const options: Record<string, OptionValue> = {};
  const mixed = new Set<string>();
  for (const [key, fallback] of Object.entries(base)) {
    const values = clips.map((clip) => clip.options[key] ?? fallback);
    if (values.every((value) => value === values[0])) options[key] = values[0]!;
    else mixed.add(key);
  }
  return { type, styleId, options, mixed };
}
