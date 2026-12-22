/**
 * Request checks of the asset channels (`AssetChannels` in `@ord/core`): the kinds of file (pictures
 * and videos) a file may be (distinct, at least one) and lists of hashes.
 */
import { ASSET_TYPES, IMAGE_LIMITS } from '@ord/core';
import type { AssetChannels } from '@ord/core';
import {
  hasExactKeys,
  isAssetKey,
  isBytes,
  isEmptyRequest,
  isSha256,
  isText,
} from './request-shapes.ts';

/** Most keys one request may keep (the page's projects' files). */
const MAX_KEPT = 10_000;

const MAX_NAME = 255;

/** Distinct kinds of file, at least one. */
function isAssetTypes(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((type) => (ASSET_TYPES as readonly unknown[]).includes(type)) &&
    new Set(value).size === value.length
  );
}

/** Keys of files of the library (hashes of copies, or link keys). */
function isHashes(value: unknown): boolean {
  return Array.isArray(value) && value.length <= MAX_KEPT && value.every(isAssetKey);
}

/** A hash, or null for every file. */
const isOptionalHashes = (value: unknown): boolean => value === null || isHashes(value);

export const ASSET_VALIDATORS: {
  readonly [C in keyof AssetChannels]: (request: unknown) => boolean;
} = {
  'assets.list': isEmptyRequest,
  'dialog.pickAsset': (value) => hasExactKeys(value, ['types']) && isAssetTypes(value.types),
  'assets.addPicture': (value) =>
    hasExactKeys(value, ['png', 'name']) &&
    isBytes(value.png, IMAGE_LIMITS.bytes) &&
    isText(value.name, MAX_NAME),
  'assets.removeUnused': (value) =>
    hasExactKeys(value, ['keep', 'only']) && isHashes(value.keep) && isOptionalHashes(value.only),
  'assets.unused': (value) => hasExactKeys(value, ['keep']) && isHashes(value.keep),
  'assets.usage': (value) =>
    hasExactKeys(value, ['sha256', 'places']) &&
    isOptionalHashes(value.sha256) &&
    typeof value.places === 'boolean',
  'assets.trash': (value) => hasExactKeys(value, ['sha256']) && isSha256(value.sha256),
};
