/**
 * The three-way merge of a look (`mergeLook`): what `followLook` in `look-follow.ts` makes of the
 * values of one clip, card look or thumbnail when a new version of a watched look comes. It merges
 * values only; which style a clip follows is the caller's to decide.
 */

import { copyData } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ElementClip } from './edit-timeline.ts';

/**
 * The part of a clip's look that is merged. A card or a thumbnail has no place on the screen to
 * give, so `anchor` and `transform` are left out.
 */
export interface MergedLook {
  options: ElementClip['options'];
  theme: ElementClip['theme'];
  anchor?: ElementClip['anchor'] | undefined;
  transform?: ElementClip['transform'] | undefined;
}

/** The look a merge gave, and the items the user changed that the new version wants otherwise. */
export interface LookMerge {
  look: MergedLook;
  /**
   * The items kept as the user had them though the new version gives them another value, by
   * name: `options.<key>`, `theme.<path>` or `place`; in the order of the look.
   */
  modified: string[];
}

/** Whether `value` is a plain object that a merge goes into key by key. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * One item merged: `undefined` stands for an item a side does not have. Pushes `name` to
 * `modified` when the user's value stays though the new version wants another. An item equal to
 * the base's counts as left alone, also when the user set it to that value: a clip stores no mark
 * of who set a value, so it follows the new version.
 */
function mergeItem(
  base: unknown,
  mine: unknown,
  next: unknown,
  name: string,
  modified: string[],
): unknown {
  const copy = (value: unknown): unknown => (value === undefined ? undefined : copyData(value));
  if (sameData(mine, base)) return copy(next);
  if (!sameData(mine, next)) modified.push(name);
  return copy(mine);
}

/**
 * The values of three records merged key by key; `deep` goes into values that are records on
 * every side that has them. A key left with no value is left out.
 */
function mergeRecord(
  base: unknown,
  mine: unknown,
  next: unknown,
  prefix: string,
  deep: boolean,
  modified: string[],
): Record<string, unknown> {
  const sides = [base, mine, next].map((side) => (isRecord(side) ? side : {}));
  const keys = [...new Set(sides.flatMap((side) => Object.keys(side)))];
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const [a, b, c] = sides.map((side) => (Object.hasOwn(side, key) ? side[key] : undefined));
    const name = `${prefix}.${key}`;
    const present = [a, b, c].filter((value) => value !== undefined);
    let value: unknown;
    if (deep && present.length > 0 && present.every(isRecord)) {
      value = mergeRecord(a, b, c, name, true, modified);
      // A record the merge left empty is empty only where a side holds an empty one: the group
      // goes as the new version has it when the user left it as it was (a group the new version
      // removed stays away), and as the user has it when the user changed it (an empty record of
      // the user's own stays, a group the user removed stays removed).
      if (Object.keys(value as object).length === 0) {
        value = sameData(b, a)
          ? c === undefined
            ? undefined
            : copyData(c)
          : isRecord(b)
            ? {}
            : undefined;
      }
    } else {
      value = mergeItem(a, b, c, name, modified);
    }
    if (value !== undefined) result[key] = value;
  }
  return result;
}

/**
 * `mine` (the clip's look now) with the new version `next` merged in, against `base` (what the
 * version last applied gave the clip). Each item is merged on its own: an item the user left as
 * the base had it takes the new version's value; an item the user changed stays theirs, and is
 * told as changed when the new version wants something else for it. A theme value whose shape
 * differs between the sides (a record on one, a plain value on another) is one item. An item is:
 * - one option, by key;
 * - one value of the theme, by its path (`accent`, `colours.text`, `fonts.title`...);
 * - where the clip is and how big: its anchor and its transform (box and animated properties,
 *   keys included) together.
 *
 * Nothing given is changed.
 */
export function mergeLook(
  base: Readonly<MergedLook>,
  mine: Readonly<MergedLook>,
  next: Readonly<MergedLook>,
): LookMerge {
  const modified: string[] = [];
  const options = mergeRecord(base.options, mine.options, next.options, 'options', false, modified);
  const theme = mergeRecord(base.theme, mine.theme, next.theme, 'theme', true, modified);
  const placeOf = (look: Readonly<MergedLook>) => ({
    anchor: look.anchor,
    transform: look.transform,
  });
  const place = mergeItem(
    placeOf(base),
    placeOf(mine),
    placeOf(next),
    'place',
    modified,
  ) as ReturnType<typeof placeOf>;
  return {
    look: {
      options: options as OptionValues,
      theme: theme as unknown as ComponentTheme,
      anchor: place.anchor,
      transform: place.transform,
    },
    modified,
  };
}
