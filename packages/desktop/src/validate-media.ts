/** Request checks of the media channels (`MediaChannels` in `@ord/core`). */
import { MAX_PEAK_WINDOWS, MEDIA_LIMITS, PEAKS_PER_WINDOW } from '@ord/core';
import type { MediaChannels } from '@ord/core';
import { hasExactKeys, isSha256 } from './request-shapes.ts';

export const MEDIA_VALIDATORS: {
  readonly [C in keyof MediaChannels]: (request: unknown) => boolean;
} = {
  'media.savePeaks': (value) =>
    hasExactKeys(value, ['key', 'stream', 'window', 'peaks']) &&
    isSha256(value.key) &&
    Number.isInteger(value.stream) &&
    (value.stream as number) >= 0 &&
    (value.stream as number) < MEDIA_LIMITS.soundTracks &&
    Number.isInteger(value.window) &&
    (value.window as number) >= 0 &&
    (value.window as number) < MAX_PEAK_WINDOWS &&
    value.peaks instanceof Float32Array &&
    value.peaks.length === PEAKS_PER_WINDOW,
};
