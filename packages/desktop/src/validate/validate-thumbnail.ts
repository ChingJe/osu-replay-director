/**
 * Request checks of the thumbnail channel (`ThumbnailChannels` in `@ord/core`): the bytes of a
 * PNG within the size accepted (what they hold is checked by the handler) and a name to offer.
 */
import { MAX_THUMBNAIL_BYTES, MAX_THUMBNAIL_NAME } from '@ord/core';
import type { ThumbnailChannels } from '@ord/core';
import { hasExactKeys, isBytes, isText } from './request-shapes.ts';

export const THUMBNAIL_VALIDATORS: {
  readonly [C in keyof ThumbnailChannels]: (request: unknown) => boolean;
} = {
  'thumbnail.save': (value) =>
    hasExactKeys(value, ['png', 'name']) &&
    isBytes(value.png, MAX_THUMBNAIL_BYTES) &&
    isText(value.name, MAX_THUMBNAIL_NAME),
};
