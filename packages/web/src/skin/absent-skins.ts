/**
 * The skins the project on screen names that cannot be read. What draws or plays such a skin
 * takes the default skin instead, under the id the project keeps.
 */

import { DEFAULT_SKIN_ID } from '@ord/core';
import type { SkinInfo, SkinPresence, UnlistedSkin } from '@ord/core';
import { call } from '../ipc.ts';

export type AbsentSkin = Exclude<SkinPresence, { state: 'here' }>;

const absent = new Map<string, AbsentSkin>();
let defaultName = 'the default skin';

/** Where each of the skins `ids` stands now; null when the library cannot be asked. */
export async function askForSkins(
  ids: Iterable<string>,
): Promise<ReadonlyMap<string, SkinPresence> | null> {
  const asked = [...new Set([DEFAULT_SKIN_ID, ...ids])];
  try {
    const found = await call('library.skinPresence', { ids: asked });
    const own = found[0];
    if (own !== undefined && own.name !== null) defaultName = own.name;
    return new Map(asked.slice(1).map((id, i) => [id, found[i + 1]!]));
  } catch {
    return null;
  }
}

/** Takes `found` as what is drawn from now on; gives the skins that can be read again. */
export function takeAbsentSkins(found: ReadonlyMap<string, SkinPresence>): string[] {
  const back: string[] = [];
  for (const [id, skin] of found) {
    if (skin.state !== 'here') absent.set(id, skin);
    else if (absent.delete(id)) back.push(id);
  }
  return back;
}

export function absentSkin(skinId: string): AbsentSkin | null {
  return absent.get(skinId) ?? null;
}

export function absentSkinIds(): Iterable<string> {
  return absent.keys();
}

/** The skin whose files `skinId` is drawn and heard with. */
export function readableSkinId(skinId: string): string {
  return absent.has(skinId) ? DEFAULT_SKIN_ID : skinId;
}

export function defaultSkinName(): string {
  return defaultName;
}

/**
 * The skins a name in a layout preset can stand for: those of the library, then those that are
 * away. `withGone` adds those that are gone, for a project that has them replaced as it opens.
 */
export async function skinsToName(withGone = false): Promise<SkinInfo[]> {
  const [listed, unlisted] = await Promise.all([
    call('library.listSkins', {}),
    call('library.unlistedSkins', {}),
  ]);
  const of = (wanted: UnlistedSkin['state']): SkinInfo[] =>
    unlisted.flatMap(({ id, name, state }) =>
      state === wanted ? [{ id, name, author: '', builtin: false }] : [],
    );
  return [...listed, ...of('away'), ...(withGone ? of('gone') : [])];
}
