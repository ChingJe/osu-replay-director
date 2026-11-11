/**
 * How much room the disk of a folder has: what a library move and an import check before they
 * write, and the margin they leave so that the disk is never filled to the last byte.
 */

import { stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { spaceMargin } from '@ord/core';

export { spaceMargin };

async function isFolder(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

/** The deepest folder of `target` and its parents that exists; null when none does. */
export async function existingAncestor(target: string): Promise<string | null> {
  let current = target;
  for (;;) {
    if (await isFolder(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/** Free space on the drive of `target` (or of the folder that would hold it), bytes. */
export async function freeSpace(target: string): Promise<number | null> {
  const dir = await existingAncestor(target);
  if (dir === null) return null;
  try {
    const info = await statfs(dir);
    return info.bavail * info.bsize;
  } catch {
    return null;
  }
}
