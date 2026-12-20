/**
 * The options the application's own styles gained since 0.1.0, written into what an older
 * version stored. A look stored before an option existed drew the value the option's absence
 * meant then, which is not always what a new look has (the style's default). The upgrade of a
 * stored project, layout preset or export job writes that value once (`withAddedOptions`), so that
 * nothing is filled in as the look is drawn and a look is always stored whole.
 *
 * - A leaderboard stored before it could rank by pp ranked by score (a new one ranks by pp), and
 *   before it could dim the other rows it drew them as they were (a new one dims them).
 * - A results card stored before 0.2.0 has no credit line.
 * - The Classic, Compact and Cards leaderboards and the Broadcast bar did not write the mods
 *   before they could (`showMods`), and a look stored then keeps not writing them.
 * - The beatmap card did not draw the mods before it could (`showMods`), and a look stored then
 *   keeps not drawing them. (The results and player cards always drew theirs: a look stored
 *   without the option is read as on.)
 * - The Arc leaderboard once dimmed the other rows by a look of its own (`otherRowsLook`), which
 *   the editor offered only to leaderboards that had it: it is gone, and such a leaderboard dims
 *   its other rows the way a new one does.
 */

import { acceptsValue } from '../styles/option-schema.ts';
import type { OptionValue } from '../styles/option-schema.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';
import { OTHER_ROWS_KEY } from '../widgets/leaderboard-other-rows.ts';
import type { LookStep } from './stored-owners.ts';

/** The key of the option that writes the mods in the styles that did not always write them. */
const SHOW_MODS_KEY = 'showMods';

/** What an element stored without an `order` ranked by. */
export const MISSING_LEADERBOARD_ORDER = 'score';

/** The value that leaves the other rows as they are: what a leaderboard stored without `Other rows` drew. */
const OTHER_ROWS_UNDIMMED = 100;

/** The key of the option the Arc leaderboard had for the way it dimmed the other rows. */
const OTHER_ROWS_LOOK_KEY = 'otherRowsLook';

/** The value a look of `style` had for each option that did not exist when it was stored. */
function addedValues(
  style: Pick<StyleDefinition, 'id' | 'type'>,
): Readonly<Record<string, OptionValue>> {
  if (!style.id.startsWith('builtin:')) return {};
  if (style.type === 'leaderboard') {
    return {
      order: MISSING_LEADERBOARD_ORDER,
      [OTHER_ROWS_KEY]: OTHER_ROWS_UNDIMMED,
      [SHOW_MODS_KEY]: false,
    };
  }
  if (style.type === 'mapInfo' || style.type === 'beatmapCard') return { [SHOW_MODS_KEY]: false };
  if (style.type === 'results') return { credit: false };
  return {};
}

/**
 * The step that completes a look with the options its style gained since it was stored, for the
 * styles of `styles`: an option the look lacks, or holds a value the option does not take, gets
 * the value the look had before the option existed. A style `styles` does not have is left as it
 * is.
 */
export function addedOptionsStep(styles: StyleRegistry): LookStep {
  return ({ styleId, options }) => {
    const style = styles.get(styleId);
    if (style === undefined) return options;
    let next: Record<string, unknown> | null = null;
    for (const [key, value] of Object.entries(addedValues(style))) {
      const spec = style.options.find((entry) => entry.key === key);
      if (spec === undefined) continue;
      if (Object.hasOwn(options, key) && acceptsValue(spec, options[key])) continue;
      next ??= { ...options };
      next[key] = value;
    }
    if (style.type === 'leaderboard' && Object.hasOwn(options, OTHER_ROWS_LOOK_KEY)) {
      next ??= { ...options };
      delete next[OTHER_ROWS_LOOK_KEY];
    }
    return next ?? options;
  };
}
