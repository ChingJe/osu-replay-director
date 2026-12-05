/** The play's mods as the items of `play.modList`. */

import { changedRateAcronyms, modItem, STYLE_PACK_LIMITS, withoutIconsFor } from '@ord/core';
import type { ModIconLookup, Value, WidgetSources } from '@ord/core';

/**
 * The play's mods that say something about it: Classic is on every stable replay, so it goes
 * from a stable play's list. A leaderboard row has no client of its own (the website's scores
 * may be either), so its mods lose Classic whichever play it is.
 */
function shownMods(acronyms: readonly string[], stable: boolean): string[] {
  return acronyms.filter((acronym) => !(stable && acronym === 'CL'));
}

/** The play's mods, one item each (`acronym`, and its icon in `icons`), at most `STYLE_PACK_LIMITS.mods`. */
export function modItems(
  sources: Readonly<WidgetSources> | null,
  icons: ModIconLookup | null = null,
): Value {
  if (sources === null) return null;
  // A mod set to a rate of its own (`DT(1.3x)`) is written as its acronym here, which an icon
  // would not tell from the plain mod: it has none.
  const shown = withoutIconsFor(icons, changedRateAcronyms(sources.mods));
  return shownMods(
    sources.mods.map((mod) => mod.acronym),
    sources.client === 'stable',
  )
    .slice(0, STYLE_PACK_LIMITS.mods)
    .map((acronym) => modItem(acronym, shown));
}
