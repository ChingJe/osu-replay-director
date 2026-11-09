/**
 * The file-system questions a library move asks: what a folder holds, whether a target can be
 * made and written, and how much room its drive has.
 */

import { randomUUID } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { readdir, stat, statfs, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isFolder } from './library-setting.ts';

/** The files of a folder, relative to it, and their sizes. */
export interface Tree {
  /** Every folder below the root (not the root), parents before their children. */
  dirs: string[];
  files: { path: string; size: number }[];
  bytes: number;
}

/**
 * Every file below `root`. A link counts as what it points to when that is a file; links to
 * folders are not followed (what they point to is not the library's).
 */
export async function readTree(root: string): Promise<Tree> {
  const tree: Tree = { dirs: [], files: [], bytes: 0 };
  const walk = async (relative: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(root, relative), { withFileTypes: true });
    } catch (error) {
      if (relative === '' && (error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        tree.dirs.push(child);
        await walk(child);
        continue;
      }
      // Follows a link (to count what it points to); a link to a folder is not a file.
      const info = await stat(path.join(root, child)).catch(() => null);
      if (!info?.isFile()) continue;
      tree.files.push({ path: child, size: info.size });
      tree.bytes += info.size;
    }
  };
  await walk('');
  return tree;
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

/**
 * Whether a file stands where one of the folders above `target` should be. POSIX systems
 * report such a path as ENOTDIR; Windows reports it as missing (ENOENT), as if the folders
 * could still be created.
 */
export async function underFile(target: string): Promise<boolean> {
  let current = path.resolve(target);
  for (;;) {
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
    const info = await stat(current).catch(() => null);
    if (info !== null) return !info.isDirectory();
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

/** Whether a file can be created in `target` (or in the folder that would hold it). */
export async function isWritable(target: string): Promise<boolean> {
  const dir = await existingAncestor(target);
  if (dir === null) return false;
  const probe = path.join(dir, `.ord-write-check-${randomUUID()}`);
  try {
    await writeFile(probe, '');
  } catch {
    return false;
  }
  await unlink(probe).catch(() => {});
  return true;
}
