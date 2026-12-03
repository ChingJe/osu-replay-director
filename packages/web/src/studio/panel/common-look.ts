/**
 * What several clips with a look selected together (element clips, or cards) have in common, for
 * the Inspector's Style section: their type (an element's type, or a card's scene; none when they
 * differ), their style (none when they differ: the picker then has no
 * selected tile) and, when the style is the same, each option's value or that it differs.
 */

import { resolveStoredOptions } from '@ord/core';
import type { OptionValue, OptionValues, StyleDefinition } from '@ord/core';
import type { StyledLook } from '@ord/core/edit';
import type { StyledType } from '@ord/core';

/** What of a clip's look is shared: its theme is its own, so it is not compared here. */
type LookIdentity = Pick<StyledLook, 'type' | 'styleId' | 'options'>;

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
 * The common look of `clips`. `valuesOf(clip)` gives the option values the clip is drawn with (an
 * option it does not store has the value it is drawn with: usually the default, but a leaderboard
 * stored without an order ranks by score); null for a style it does not know, whose options are
 * then not looked at.
 */
export function commonLook(
  clips: readonly LookIdentity[],
  valuesOf: (clip: LookIdentity) => OptionValues | null,
): CommonLook {
  const first = clips[0];
  if (first === undefined) return { type: null, styleId: null, options: {}, mixed: new Set() };
  const type = clips.every((clip) => clip.type === first.type) ? first.type : null;
  const styleId =
    type !== null && clips.every((clip) => clip.styleId === first.styleId) ? first.styleId : null;
  if (styleId === null) return { type, styleId, options: {}, mixed: new Set() };
  const drawn = clips.map(valuesOf);
  const options: Record<string, OptionValue> = {};
  const mixed = new Set<string>();
  const keys = drawn.every((values) => values !== null) ? Object.keys(drawn[0] ?? {}) : [];
  for (const key of keys) {
    const values = drawn.map((own) => own![key]!);
    if (values.every((value) => value === values[0])) options[key] = values[0]!;
    else mixed.add(key);
  }
  return { type, styleId, options, mixed };
}

/**
 * `valuesOf` for {@link commonLook}: the option values a clip is drawn with in its style among
 * `styles` (see `resolveStoredOptions`); null for a style that is not among them.
 */
export function drawnValuesIn(
  styles: readonly Pick<StyleDefinition, 'id' | 'type' | 'options'>[],
): (clip: LookIdentity) => OptionValues | null {
  return (clip) => {
    const style = styles.find((entry) => entry.id === clip.styleId);
    return style === undefined ? null : resolveStoredOptions(style, clip.options).values;
  };
}
