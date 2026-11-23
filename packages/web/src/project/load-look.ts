/** The skin and gameplay look a playback is loaded with, and comparing two of them. */

import { sameData } from '@ord/core';
import type { GameplayLook } from '@ord/core';

/** What a playback is loaded with besides its beatmap: the skin and the gameplay look. */
export interface LoadLook {
  readonly skinId: string;
  readonly gameplay: GameplayLook;
}

/** Whether two looks load a playback the same way (the values are compared as they are). */
export function sameLook(a: LoadLook, b: LoadLook): boolean {
  return a.skinId === b.skinId && sameData(a.gameplay, b.gameplay);
}
