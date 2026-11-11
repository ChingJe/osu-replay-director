/** Request checks of the media channels (`MediaChannels` in `@ord/core`). */
import { MAX_PEAK_WINDOWS, PEAKS_PER_WINDOW } from '@ord/core';
import type { MediaChannels } from '@ord/core';
import { hasExactKeys, isSha256 } from './request-shapes.ts';

/** The most sound tracks of a file that are kept (the others are listed only). */
const MAX_STREAMS = 16;

export const MEDIA_VALIDATORS: {
  readonly [C in keyof MediaChannels]: (request: unknown) => boolean;
} = {
  'media.savePeaks': (value) =>
    hasExactKeys(value, ['key', 'stream', 'window', 'peaks']) &&
    isSha256(value.key) &&
    Number.isInteger(value.stream) &&
    (value.stream as number) >= 0 &&
    (value.stream as number) < MAX_STREAMS &&
    Number.isInteger(value.window) &&
    (value.window as number) >= 0 &&
    (value.window as number) < MAX_PEAK_WINDOWS &&
    value.peaks instanceof Float32Array &&
    value.peaks.length === PEAKS_PER_WINDOW,
};
