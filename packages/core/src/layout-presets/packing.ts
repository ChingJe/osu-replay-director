/**
 * Which files a layout preset or a project packs. A file holds at most `LAYOUT_PRESET_LIMITS.assetBytes` of
 * one file and `totalBytes` of all of them; a file that would pass the limits is only named by
 * the layout preset (`LayoutPresetAsset.packed` false). The user may also choose to leave a file out
 * (`exclude`): it is then only named too, and shows as missing where the file is opened.
 */

import { isLinkKey } from '../asset-refs.ts';
import { LAYOUT_PRESET_LIMITS } from './layout-preset.ts';

/**
 * The files of `files` (by hash) that fit the limits when packed: smallest first, so that as many
 * as possible go, each one that fits the room left. The others are only named. The files in
 * `exclude` (those the user chose not to pack) are named without taking any room, and so are the
 * files the library only points to (a link key): there is nothing of them to pack, and on another
 * computer they show Media offline.
 */
export function planPacking(
  files: readonly { sha256: string; bytes: number }[],
  options: { readonly exclude?: ReadonlySet<string> } = {},
): {
  packed: Set<string>;
  named: Set<string>;
} {
  const packed = new Set<string>();
  const named = new Set<string>();
  let total = 0;
  const bySize = [...files].sort(
    (a, b) => a.bytes - b.bytes || (a.sha256 < b.sha256 ? -1 : a.sha256 > b.sha256 ? 1 : 0),
  );
  for (const file of bySize) {
    if (
      isLinkKey(file.sha256) ||
      options.exclude?.has(file.sha256) === true ||
      file.bytes > LAYOUT_PRESET_LIMITS.assetBytes ||
      total + file.bytes > LAYOUT_PRESET_LIMITS.totalBytes
    ) {
      named.add(file.sha256);
    } else {
      packed.add(file.sha256);
      total += file.bytes;
    }
  }
  return { packed, named };
}

/** Why a file cannot be ticked to be packed. */
export type PackingBlock = 'too-large' | 'no-room' | 'linked';

/**
 * Why a file of `bytes` cannot be packed beside the files already packed (`packedBytes` in all);
 * null when it can. A file the library only points to (its `key` is a link key) never can; nor
 * can one over the limit of one file; one that would take the total past its limit cannot until
 * something else is left out.
 */
export function packingBlock(
  bytes: number,
  packedBytes: number,
  key?: string,
): PackingBlock | null {
  if (key !== undefined && isLinkKey(key)) return 'linked';
  if (bytes > LAYOUT_PRESET_LIMITS.assetBytes) return 'too-large';
  if (packedBytes + bytes > LAYOUT_PRESET_LIMITS.totalBytes) return 'no-room';
  return null;
}

/** `block` in words for the user. */
export function packingBlockText(block: PackingBlock): string {
  switch (block) {
    case 'linked':
      return 'Linked file: the original is not packed';
    case 'too-large':
      return 'Over 300 MB: too large to pack';
    case 'no-room':
      return 'Not enough room: files are packed up to 1 GB in all';
  }
}
