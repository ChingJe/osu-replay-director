/**
 * The drafts the project is drawn in and their pictures and fonts: fetched when the page does not
 * have them, and loaded before a clip is given one (so that nothing is blank for a moment).
 * (Keeping them while a folder shows them is `holdDrafts` of the installed packs.)
 */

import { refreshDrafts } from '../render/pack/draft-packs.ts';
import type { FetchDrafts } from '../render/pack/draft-packs.ts';
import { currentStyles, packSourceOf } from '../render/pack/installed-packs.ts';
import { preparePacks } from '../render/pack/pack-resources.ts';

/**
 * Gets the drafts `ids` into the page and loads their pictures and fonts; false when one cannot
 * be had.
 */
export async function prepareDrafts(ids: readonly string[], fetch: FetchDrafts): Promise<boolean> {
  if (ids.some((id) => currentStyles().get(id) === undefined)) {
    try {
      await refreshDrafts(fetch);
    } catch {
      return false;
    }
  }
  const sources = ids.map((id) => packSourceOf(id));
  if (sources.some((source) => source === undefined)) return false;
  await preparePacks(sources.filter((source) => source !== undefined));
  return true;
}
