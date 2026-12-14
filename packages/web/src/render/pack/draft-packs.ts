/**
 * The drafts of the style folders: the versions of a watched folder's style the main process
 * keeps as styles of their own. Every page that draws a project needs the ones it names (the
 * studio's page, and the page that draws an export), so that a clip drawn in one is not drawn in
 * the default style of its kind.
 */

import type { InstalledStylePack } from '@ord/core';
import { call } from '../../ipc.ts';
import { addDraftPacks, draftIds } from './installed-packs.ts';

/**
 * Asks the main process for the drafts `except` lists none of; with `want`, only those of the ids
 * it lists (what the page needs, not every draft there is).
 */
export type FetchDrafts = (except: string[], want?: string[]) => Promise<InstalledStylePack[]>;

const fromMain: FetchDrafts = (except, want) =>
  call('styleFolders.drafts', want === undefined ? { except } : { except, want });

/**
 * Fetches the drafts the page does not have yet (those of `want`, when given) and registers them.
 */
export async function refreshDrafts(
  fetch: FetchDrafts = fromMain,
  want?: readonly string[],
): Promise<void> {
  addDraftPacks(await fetch(draftIds(), want === undefined ? undefined : [...want]));
}
