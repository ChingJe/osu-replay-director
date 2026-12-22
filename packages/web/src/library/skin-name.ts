/**
 * The name the library gives a skin: what the `{skin}` token of the video's text and of the
 * thumbnail writes, the same in the preview and in the export.
 */

import { call, onLibraryChanged } from '../ipc.ts';
import { absentSkinIds, defaultSkinName } from '../skin/absent-skins.ts';

/** The names of the library's skins by id, kept up to date; the one map every caller is given. */
const names = new Map<string, string>();
let watching = false;

/**
 * Reads the library's skins again into the shared map. A list that cannot be had leaves what is
 * known (a name that is missing then keeps the text's fallback, not an empty name).
 */
async function refresh(): Promise<void> {
  try {
    const skins = await call('library.listSkins', {});
    names.clear();
    for (const skin of skins) names.set(skin.id, skin.name);
    // As the export writes it, which is made without them.
    for (const id of absentSkinIds()) names.set(id, defaultSkinName());
  } catch {
    // Keep the names known.
  }
}

/**
 * The names of the library's skins by id: the same map every time, read now and read again
 * whenever the library announces its skins changed (a skin imported while a project is open).
 */
export async function skinNames(): Promise<ReadonlyMap<string, string>> {
  const ord = typeof window === 'undefined' ? undefined : window.ord;
  // A bridge that cannot listen (a partial one in a test) announces nothing.
  if (!watching && ord !== undefined && typeof ord.on === 'function') {
    watching = true;
    onLibraryChanged(ord, (kinds) => {
      if (kinds.includes('skins')) void refresh();
    });
  }
  await refresh();
  return names;
}

/** What is told of a skin that could not be loaded; `instead` says what happens without it. */
export function skinNotLoaded(skinId: string, instead: string): string {
  const name = names.get(skinId) ?? '';
  const skin = name === '' ? 'A skin of this video' : `The skin “${name}”`;
  return `${skin} could not be loaded; ${instead}.`;
}

/** The name of the skin `skinId`; empty when the library does not list it or cannot be asked. */
export async function skinName(skinId: string): Promise<string> {
  return (await skinNames()).get(skinId) ?? '';
}
