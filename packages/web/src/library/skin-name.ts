/**
 * The name the library gives a skin: what the `{skin}` token of the video's text and of the
 * thumbnail writes, the same in the preview and in the export.
 */

import { call } from '../ipc.ts';

/** The names of the skins the library lists, by id; empty when it cannot be asked. */
export async function skinNames(): Promise<ReadonlyMap<string, string>> {
  try {
    const skins = await call('library.listSkins', {});
    return new Map(skins.map((skin) => [skin.id, skin.name]));
  } catch {
    return new Map();
  }
}

/** The name of the skin `skinId`; empty when the library does not list it or cannot be asked. */
export async function skinName(skinId: string): Promise<string> {
  return (await skinNames()).get(skinId) ?? '';
}
