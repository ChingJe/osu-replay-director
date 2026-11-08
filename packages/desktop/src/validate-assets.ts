/**
 * Request checks of the asset channels (`AssetChannels` in `@ord/core`): the kinds of file (pictures
 * and videos) a file may be (distinct, at least one) and lists of hashes.
 */
import { ASSET_TYPES, SHA256_HEX } from '@ord/core';
import type { AssetChannels } from '@ord/core';
import { hasExactKeys, isEmptyRequest } from './request-shapes.ts';

/** Most hashes one request may keep (the page's projects' files). */
const MAX_KEPT = 10_000;

/** Distinct kinds of file, at least one. */
function isAssetTypes(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((type) => (ASSET_TYPES as readonly unknown[]).includes(type)) &&
    new Set(value).size === value.length
  );
}

function isHashes(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= MAX_KEPT &&
    value.every((hash) => typeof hash === 'string' && SHA256_HEX.test(hash))
  );
}

/** A hash, or null for every file. */
const isOptionalHashes = (value: unknown): boolean => value === null || isHashes(value);

export const ASSET_VALIDATORS: {
  readonly [C in keyof AssetChannels]: (request: unknown) => boolean;
} = {
  'assets.list': isEmptyRequest,
  'dialog.pickAsset': (value) => hasExactKeys(value, ['types']) && isAssetTypes(value.types),
  'assets.removeUnused': (value) => hasExactKeys(value, ['keep']) && isHashes(value.keep),
  'assets.unusedSize': (value) => hasExactKeys(value, ['keep']) && isHashes(value.keep),
  'assets.usage': (value) => hasExactKeys(value, ['sha256']) && isOptionalHashes(value.sha256),
  'assets.trash': (value) =>
    hasExactKeys(value, ['sha256']) &&
    typeof value.sha256 === 'string' &&
    SHA256_HEX.test(value.sha256),
};
