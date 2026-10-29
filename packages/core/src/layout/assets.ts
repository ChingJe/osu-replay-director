/**
 * Files a video's look uses (the pictures and videos of elements the user adds), referred to by
 * the SHA-256 of their content: the library keeps each file once under its hash, and a style
 * profile packs the files it refers to.
 */

import { fail, list, object, oneOf, pattern, text } from '../field-checks.ts';

export const ASSET_TYPES = ['png', 'jpeg', 'webp', 'gif', 'mp4', 'webm'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

/** The SHA-256 of a file in lower-case hex. */
export const SHA256_HEX = /^[0-9a-f]{64}$/;
/** Most files one look refers to. */
export const MAX_ASSETS = 100;

export interface AssetRef {
  sha256: string;
  type: AssetType;
  /** The file's name when it was added, only for showing (at most 255 characters). */
  name: string;
}

/** Throws `Invalid` at the first entry of `value` that is not an `AssetRef`, or a hash listed twice. */
export function checkAssetRefs(value: unknown, path: string): void {
  const assets = list(value, path, MAX_ASSETS);
  const hashes = new Set<string>();
  for (const [index, asset] of assets.entries()) {
    const at = `${path}[${index}]`;
    const fields = object(asset, at, ['sha256', 'type', 'name']);
    const hash = pattern(fields.sha256, `${at}.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex');
    if (hashes.has(hash)) fail(`${at}.sha256`, 'a file not listed before');
    hashes.add(hash);
    oneOf(fields.type, `${at}.type`, ASSET_TYPES);
    text(fields.name, `${at}.name`, 255);
  }
}
