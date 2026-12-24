/**
 * What the user may tick to be packed in a file that takes things along (an exported project, a
 * saved layout preset): which files cannot be ticked and why, and the total of what is ticked.
 * The rules of the limits are core's (`packingBlock`); the main process checks them again.
 */

import { PROJECT_ARCHIVE_LIMITS, packingBlock, packingBlockText } from '@ord/core';
import { formatBytes } from '../text-format.ts';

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
    const block = packingBlock(file.bytes, packedBytes, file.sha256);
    blocks.set(file.sha256, block === null ? null : packingBlockText(block));
  }
  return blocks;
}

/** Most file names the note of the files that are not packed lists. */
const MOST_NAMED = 5;

/**
 * What is said of the files that are not packed (a linked file, one over the limits, one the user
 * left out): their names, and that on another computer they show Media offline; null when every
 * file is packed.
 */
export function notPackedText(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  return `These files are not packed: ${listNames(names)}. On another computer they show Media offline.`;
}

/** The first of `names`, and how many more there are. */
function listNames(names: readonly string[]): string {
  const listed = names.slice(0, MOST_NAMED).join(', ');
  return names.length > MOST_NAMED ? `${listed} and ${names.length - MOST_NAMED} more` : listed;
}

/** Why the replay file cannot be ticked; null when it can. */
export function replayBlock(bytes: number): string | null {
  return bytes > PROJECT_ARCHIVE_LIMITS.replayBytes
    ? `Over ${formatBytes(PROJECT_ARCHIVE_LIMITS.replayBytes)}: too large to pack`
    : null;
}

/** What the row of a project's kept website data says of it. */
export const WEBSITE_NOTE = 'Names, scores and avatars of the players on the leaderboards';

/** Why the website data cannot be ticked; null when it can. */
export function websiteBlock(pictureBytes: number): string | null {
  return pictureBytes > PROJECT_ARCHIVE_LIMITS.websiteBytes
    ? `Over ${formatBytes(PROJECT_ARCHIVE_LIMITS.websiteBytes)} of website pictures: too large to pack`
    : null;
}

/** What is said of the projects whose website data is too large to pack; null when none is. */
export function websiteLeftText(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const limit = formatBytes(PROJECT_ARCHIVE_LIMITS.websiteBytes);
  return `Over ${limit} of website pictures, so no website data is packed for: ${listNames(names)}.`;
}

/** Why the beatmap set cannot be ticked; null when it can. */
export function beatmapSetBlock(bytes: number): string | null {
  return bytes > PROJECT_ARCHIVE_LIMITS.beatmapSetBytes ? 'Over 1 GB: too large to include' : null;
}
