/**
 * Which files a profile packs. A profile file holds at most `PROFILE_LIMITS.assetBytes` of one
 * file and `totalBytes` of all of them; a file that would pass the limits is only named by the
 * profile (`ProfileAsset.packed` false).
 */

import { PROFILE_LIMITS } from './profile.ts';

/**
 * The files of `files` (by hash) that fit the limits when packed: smallest first, so that as many
 * as possible go, each one that fits the room left. The others are only named.
 */
export function planPacking(files: readonly { sha256: string; bytes: number }[]): {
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
    if (file.bytes > PROFILE_LIMITS.assetBytes || total + file.bytes > PROFILE_LIMITS.totalBytes) {
      named.add(file.sha256);
    } else {
      packed.add(file.sha256);
      total += file.bytes;
    }
  }
  return { packed, named };
}
