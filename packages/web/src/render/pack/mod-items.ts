/** The play's mods as the items of `play.modList`. */

import {
  acronymsInWrittenOrder,
  changedRateAcronyms,
  modItem,
  STYLE_PACK_LIMITS,
  withoutIconsFor,
} from '@ord/core';
import type { ModIconLookup, Value, WidgetSources } from '@ord/core';

/**
 * The play's mods that say something about it: Classic is on every stable replay, so it goes
 * from a stable play's list. A leaderboard row has no client of its own (the website's scores
 * may be either), so its mods lose Classic whichever play it is.
 */
function shownMods(acronyms: readonly string[], stable: boolean): string[] {
  return acronymsInWrittenOrder(acronyms).filter((acronym) => !(stable && acronym === 'CL'));
}

/**
 * The acronyms of the mods a Mods element draws for a play of `client` with `mods`: what the
 * element and the Inspector's note about an empty element both ask, so they cannot differ.
 */
export function drawnMods(
  mods: readonly { readonly acronym: string }[],
  client: 'stable' | 'lazer',
): string[] {
  return shownMods(
    mods.map((mod) => mod.acronym),
    client === 'stable',
  ).slice(0, STYLE_PACK_LIMITS.mods);
}

/**
 * The play's mods, one item each (`acronym`, and its icon in `icons`), at most
 * `STYLE_PACK_LIMITS.mods`. `speedBeside`: the style that reads them writes a speed of its own
 * beside them; without it a mod at such a speed has no icon, which would not tell the speed.
 */
export function modItems(
  sources: Readonly<WidgetSources> | null,
  icons: ModIconLookup | null = null,
  speedBeside = false,
): Value {
  if (sources === null) return null;
  const shown = speedBeside ? icons : withoutIconsFor(icons, changedRateAcronyms(sources.mods));
  return drawnMods(sources.mods, sources.client).map((acronym) => modItem(acronym, shown));
}
