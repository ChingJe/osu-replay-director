/**
 * Whether the disk of the library has room for what an import writes: the size of the file (or
 * the converted file's estimated size) and the margin a move of the library keeps too, so that
 * the disk is never filled to the last byte. A message tells the user which disk and by how
 * much, as "Not enough space on D: (needs 8.6 GB, 3.1 GB free)."
 */

import path from 'node:path';
import { OrdError } from '../errors.ts';
import { freeSpace, spaceMargin } from '../fs/free-space.ts';

/** `1.5 GB`, `320 KB`: a size for people, in powers of 1,024. */
export function sizeText(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 1024)
    return `${Math.max(0, Math.round(bytes || 0))} bytes`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 && digits === 1 ? Math.round(value) : value.toFixed(digits)} ${units[unit]}`;
}

/** How the disk of `folder` is called for the user: its drive letter on Windows, else "the disk of the library". */
export function diskName(folder: string): string {
  const drive = /^([A-Za-z]):/.exec(path.win32.parse(folder).root);
  return drive === null ? 'the disk of the library' : `${drive[1]!.toUpperCase()}:`;
}

/**
 * NO_SPACE when the disk of `folder` has less than `bytes` free plus the margin; nothing when it
 * has enough or the system cannot tell.
 */
export async function requireSpace(
  folder: string,
  bytes: number,
  free: (folder: string) => Promise<number | null> = freeSpace,
): Promise<void> {
  const needed = bytes + spaceMargin(bytes);
  const available = await free(folder);
  if (available === null || available >= needed) return;
  throw new OrdError(
    'NO_SPACE',
    `Not enough space on ${diskName(folder)} (needs ${sizeText(needed)}, ${sizeText(available)} free).`,
  );
}
