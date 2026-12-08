/**
 * The library's skins as the panel's pickers list them. A picker is made again whenever the panel
 * is drawn, and it asks the library for its skins then; until the answer comes it would list one
 * skin, and a list the user has open would not be the one it was before the redraw. So a picker
 * starts from the skins the last answer gave, which the new answer then replaces.
 */

import type { SkinInfo } from '@ord/core';
import { call } from '../../ipc.ts';

let known: readonly SkinInfo[] = [];

/** The skins the library last said it has (none before the first answer). */
export function knownSkins(): readonly SkinInfo[] {
  return known;
}

/** Asks the library for its skins, and remembers the answer for `knownSkins`. */
export async function listSkins(): Promise<SkinInfo[]> {
  const skins = await call('library.listSkins', {});
  known = skins;
  return skins;
}
