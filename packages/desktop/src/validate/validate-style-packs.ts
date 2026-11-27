/**
 * Request checks of the style pack channels (`StylePackChannels` in `@ord/core`): tokens of files
 * offered for install, hashes, style ids.
 */
import { STYLE_ID } from '@ord/core';
import type { StylePackChannels } from '@ord/core';
import { isOfferToken } from './offered-paths.ts';
import { hasExactKeys, isEmptyRequest, isSha256 } from './request-shapes.ts';

export const STYLE_PACK_VALIDATORS: {
  readonly [C in keyof StylePackChannels]: (request: unknown) => boolean;
} = {
  'stylePacks.list': isEmptyRequest,
  'stylePacks.pickFile': isEmptyRequest,
  'stylePacks.previewInstall': (value) =>
    hasExactKeys(value, ['token']) && isOfferToken(value.token),
  'stylePacks.install': (value) =>
    hasExactKeys(value, ['token', 'sha256', 'replace']) &&
    isOfferToken(value.token) &&
    isSha256(value.sha256) &&
    typeof value.replace === 'boolean',
  'stylePacks.remove': (value) =>
    hasExactKeys(value, ['id']) && typeof value.id === 'string' && STYLE_ID.test(value.id),
};
