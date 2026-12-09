/** Makes the `SkinSource` of a skin that was loaded. */

import type { SkinIni } from '@ord/core';
import type { SkinTextures } from './skin-textures.ts';
import type { SkinSource } from './types.ts';

/** The number the next loaded skin's token gets (`SkinSource.token`). */
let nextSkinToken = 0;

/**
 * The skin as loaded, for the parts of a HUD that draw its pictures. The token is new each time
 * (the same skin loaded twice has two), so that a part made with a skin is made again when that
 * skin is let go of and loaded anew.
 */
export function createSkinSource(textures: SkinTextures, ini: SkinIni): SkinSource {
  return { token: `skin-${nextSkinToken++}`, textures, ini };
}
