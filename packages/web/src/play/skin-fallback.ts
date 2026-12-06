/**
 * Setting a playback up when the skin the project names exists but cannot be loaded (a damaged
 * file, a folder that went away): it is set up again with the default skin, so that the screen
 * (and its Skin menu, where another skin can be chosen) is there. Nothing is written to the
 * project; `PlayerPlays` tells once that the skin could not be loaded.
 */

import { DEFAULT_SKIN_ID } from '@ord/core';
import { SkinLoadError } from '../playback/load.ts';

/** The result of `setUp` and the skin it was finally made with. */
export interface SetUpWithSkin<T> {
  readonly setup: T;
  readonly skinId: string;
}

/**
 * Calls `setUp(skinId)`, and when it fails to load a skin other than the default one, again with the
 * default skin (its error is the one thrown when that fails too). Does not try again once `gone`
 * says the playback was replaced.
 */
export async function setUpWithSkinFallback<T>(
  skinId: string,
  setUp: (skinId: string) => Promise<T>,
  gone: () => boolean,
): Promise<SetUpWithSkin<T>> {
  try {
    return { setup: await setUp(skinId), skinId };
  } catch (error) {
    // Only a failure of the skin is a reason to try another: any other (the replay, the beatmap,
    // the sounds) would fail again, and is shown as it is.
    if (!(error instanceof SkinLoadError) || gone() || skinId === DEFAULT_SKIN_ID) throw error;
    console.warn('The skin of the project could not be loaded:', error);
    return { setup: await setUp(DEFAULT_SKIN_ID), skinId: DEFAULT_SKIN_ID };
  }
}
