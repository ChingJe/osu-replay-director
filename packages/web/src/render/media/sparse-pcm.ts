/**
 * The windows a media file's sound is decoded in (`sound-windows.ts`): N samples each, at fixed
 * places on the track's clock.
 */

import { SOUND_WINDOW_FRAMES } from '@ord/core';

/** N: the samples of a window (about 10.9 seconds at 48 kHz); a power of two. */
export const WINDOW_FRAMES = SOUND_WINDOW_FRAMES;
