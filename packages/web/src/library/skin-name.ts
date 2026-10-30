/**
 * The name the library gives a skin: what the `{skin}` token of the video's text and of the
 * thumbnail writes, the same in the preview and in the export.
 */

import { call } from '../ipc.ts';

/** The name of the skin `skinId`; empty when the library does not list it or cannot be asked. */
export async function skinName(skinId: string): Promise<string> {
  try {
    const skins = await call('library.listSkins', {});
    return skins.find((skin) => skin.id === skinId)?.name ?? '';
  } catch {
    return '';
  }
}
