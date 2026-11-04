/**
 * What the user may tick to be packed in a file that takes things along (an exported project, a
 * saved style profile): which files cannot be ticked and why, and the total of what is ticked.
 * The rules of the limits are core's (`packingBlock`); the main process checks them again.
 */

import { PROJECT_ARCHIVE_LIMITS, packingBlock, packingBlockText } from '@ord/core';
import { formatBytes } from '../messages.ts';

/**
 * For each file of `files` not in `packed`, why it cannot be ticked now (null: it can); a file
 * that is packed can always be unticked, so it has no entry.
 */
export function packBlocks(
  files: readonly { readonly sha256: string; readonly bytes: number }[],
  packed: ReadonlySet<string>,
): Map<string, string | null> {
  const packedBytes = files.reduce(
    (sum, file) => sum + (packed.has(file.sha256) ? file.bytes : 0),
    0,
  );
  const blocks = new Map<string, string | null>();
  for (const file of files) {
    if (packed.has(file.sha256)) continue;
    const block = packingBlock(file.bytes, packedBytes);
    blocks.set(file.sha256, block === null ? null : packingBlockText(block));
  }
  return blocks;
}

/** Why the replay file cannot be ticked; null when it can. */
export function replayBlock(bytes: number): string | null {
  return bytes > PROJECT_ARCHIVE_LIMITS.replayBytes
    ? `Over ${formatBytes(PROJECT_ARCHIVE_LIMITS.replayBytes)}: too large to pack`
    : null;
}

/** Why the beatmap set cannot be ticked; null when it can. */
export function beatmapSetBlock(bytes: number): string | null {
  return bytes > PROJECT_ARCHIVE_LIMITS.beatmapSetBytes ? 'Over 1 GB: too large to include' : null;
}
