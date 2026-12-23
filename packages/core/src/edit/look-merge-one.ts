/**
 * One clip, card look or thumbnail of a followed look merged in the space of the style it is drawn
 * in (`mergeOne`): the options made whole against that style, the base's carried to it, and what
 * the item keeps for other versions (`kept-options.ts`) weighed in. `mergeLook` merges the values;
 * `followLook` decides which items are merged and with what.
 */

import { copyData } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import { carryOptions } from '../scenes/carry-options.ts';
import { isKeptKey, keptOf, KEPT_BOX_KEY, withoutKept } from '../styles/kept-options.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import type { OptionSchema, OptionValues } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { mergeLook } from './look-merge.ts';
import type { MergedLook } from './look-merge.ts';
import type { StyleVersionContext } from './style-versions.ts';

/** The part of a clip's look that sits where it is and how big. */
type Place = Pick<MergedLook, 'anchor' | 'transform'>;

/** The options and theme of a card or a thumbnail, and the style they are of. */
export interface Valued {
  styleId: string;
  options: OptionValues;
  theme: MergedLook['theme'];
}

/** The options of `styleId`; null for a style the registry does not have. */
function schemaOf(styles: StyleRegistry, styleId: string): OptionSchema | null {
  return styles.get(styleId)?.options ?? null;
}

/** `options` made whole against `schema` (every option given), without what a clip keeps. */
function wholeOptions(schema: OptionSchema, options: OptionValues): OptionValues {
  return resolveOptions(schema, withoutKept(options)).values;
}

/**
 * The base's options in the space of the style `to` a clip is drawn in: made for `from` (the
 * style of the version the base is), carried as a clip's are when its style is replaced. The
 * options are compared in that space: the clip's own come from the swap (`carryOptions`), the new
 * version's already are.
 */
function baseOptions(
  styles: StyleRegistry,
  options: OptionValues,
  from: string,
  to: string,
): OptionValues {
  const target = schemaOf(styles, to)!;
  const source = from === to ? null : schemaOf(styles, from);
  if (source === null) return wholeOptions(target, options);
  return wholeOptions(target, carryOptions(wholeOptions(source, options), source, target));
}

/** The reserved key of the option `key`'s value; the one of the kept box is its own. */
function optionOfKept(key: string): string | null {
  if (!isKeptKey(key) || key === KEPT_BOX_KEY) return null;
  return key.charAt(5).toLowerCase() + key.slice(6);
}

/** Stands in a base's option for a value the clip keeps waiting: equal to no value there is. */
const WAITING = '\u0000waiting';

/** What one merge gave: the clip's values, and what stayed the person's. */
interface Merged extends Place {
  options: OptionValues;
  theme: MergedLook['theme'];
  modified: string[];
}

/** One item to merge: the values of the base (null: none), of the clip, and of the new version. */
interface Sides {
  /** The style the clip is drawn in after the change. */
  styleId: string;
  base: (Valued & Partial<Place>) | null;
  /** The clip before it was drawn in `styleId`: what the person left is decided on it. */
  was: Valued & Partial<Place>;
  /** The clip drawn in `styleId`: its options carried (what it kept still in them), its box scaled. */
  mine: Valued & Partial<Place>;
  next: Valued & Partial<Place>;
}

/** The look of a side as `mergeLook` takes it. */
function asLook(side: Valued & Partial<Place>, options: OptionValues): MergedLook {
  return {
    options,
    theme: side.theme,
    anchor: side.anchor,
    transform: side.transform,
  };
}

/**
 * `mine` merged with the new version against the base, or given the new version's values whole
 * (`replace`). Null when the merge changes nothing (a style the registry lacks, or no base).
 * What a style cannot take stays in the clip under its reserved keys (`kept-options.ts`), so that
 * going to other versions and back gives the values there were.
 */
export function mergeOne(
  context: StyleVersionContext,
  sides: Sides,
  mode: 'merge' | 'replace',
): Merged | null {
  const schema = schemaOf(context.styles, sides.styleId);
  if (schema === null) return null;
  const next = asLook(sides.next, wholeOptions(schema, sides.next.options));
  if (mode === 'replace') {
    return {
      options: next.options,
      theme: copyData(next.theme),
      anchor: next.anchor,
      transform: next.transform === undefined ? next.transform : copyData(next.transform),
      modified: [],
    };
  }
  if (sides.base === null) return null;
  const given = wholeOptions(schema, sides.mine.options);
  const fromBase: Record<string, OptionValues[string]> = {
    ...baseOptions(context.styles, sides.base.options, sides.base.styleId, sides.styleId),
  };
  // A value the clip waits to show in another version (it keeps it, and draws the default) is the
  // person's whatever the base gives, even when the default is what the base gave.
  for (const [key, value] of Object.entries(keptOf(sides.mine.options))) {
    const option = optionOfKept(key);
    if (option !== null && !sameData(value, given[option])) fromBase[option] = WAITING;
  }
  const base = asLook(sides.base, fromBase);
  const { was } = sides;
  const mine: MergedLook = {
    options: given,
    theme: sides.mine.theme,
    anchor: was.anchor,
    transform: was.transform,
  };
  const merged = mergeLook(base, mine, next);
  // The place is the new version's when the person left it as the base had it; else it is theirs.
  const tookPlace = sameData(
    { anchor: base.anchor, transform: base.transform },
    { anchor: mine.anchor, transform: mine.transform },
  );
  // A box the layout gave and the person did not size is not scaled with the style.
  const boxGiven = sides.base.transform?.rect ?? null;
  const leftBox = boxGiven !== null && sameData(was.transform?.rect, boxGiven);
  const place = tookPlace
    ? { anchor: merged.look.anchor, transform: merged.look.transform }
    : { anchor: sides.mine.anchor, transform: leftBox ? was.transform : sides.mine.transform };
  // What the clip keeps of an option the merge now gives from the new version is not the person's
  // any more; the rest of what it keeps stays.
  const kept: Record<string, OptionValues[string]> = {};
  for (const [key, value] of Object.entries(keptOf(sides.mine.options))) {
    const option = optionOfKept(key);
    const moved = option !== null && !sameData(merged.look.options[option], given[option]);
    if (!moved && !((tookPlace || leftBox) && key === KEPT_BOX_KEY)) kept[key] = value;
  }
  return {
    options: { ...merged.look.options, ...kept },
    theme: merged.look.theme,
    ...place,
    modified: merged.modified,
  };
}
