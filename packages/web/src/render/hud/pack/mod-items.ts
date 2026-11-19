/** The play's mods as the items of `play.modList`. */

import { STYLE_PACK_LIMITS } from '@ord/core';
import type { Item, Value, WidgetSources } from '@ord/core';

/**
 * The play's mods that say something about it: Classic is on every stable replay, so it goes
 * from a stable play's list. A leaderboard row has no client of its own (the website's scores
 * may be either), so its mods lose Classic whichever play it is.
 */
function shownMods(acronyms: readonly string[], stable: boolean): string[] {
  return acronyms.filter((acronym) => !(stable && acronym === 'CL'));
}

/** The play's mods, one item each (`acronym`), at most `STYLE_PACK_LIMITS.modListItems`. */
export function modItems(sources: Readonly<WidgetSources> | null): Value {
  if (sources === null) return null;
  return shownMods(
    sources.mods.map((mod) => mod.acronym),
    sources.client === 'stable',
  )
    .slice(0, STYLE_PACK_LIMITS.modListItems)
    .map((acronym): Item => ({ acronym }));
}
