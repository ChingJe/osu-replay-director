/**
 * The file-system questions a library move asks: what a folder holds, whether a target can be
 * made and written, and how much room its drive has.
 */

import { randomUUID } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { existingAncestor } from '../fs/free-space.ts';

/** The files of a folder, relative to it, and their sizes. */
export interface Tree {
  /** Every folder below the root (not the root), parents before their children. */
  dirs: string[];
  files: { path: string; size: number }[];
  /** The links to folders and to what is not there: none of what they lead to is in `files`. */
  links: string[];
  bytes: number;
}

/**
 * Every file below `root`. A link counts as what it points to when that is a file; other links
 * are listed and not followed (what they point to is not the library's to copy or remove).
 */
export async function readTree(root: string): Promise<Tree> {
  const tree: Tree = { dirs: [], files: [], links: [], bytes: 0 };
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
      if (!info?.isFile()) {
        if (entry.isSymbolicLink()) tree.links.push(child);
        continue;
      }
      tree.files.push({ path: child, size: info.size });
      tree.bytes += info.size;
    }
  };
  await walk('');
  return tree;
}

/**
 * A folder of `tree` that holds an installation of osu! (two of what stable has, or what lazer
 * has); null when there is none.
 */
export function osuInTree(tree: Tree): string | null {
  const names = new Map<string, Set<string>>();
  const add = (entry: string): void => {
    const folder = path.dirname(entry);
    names.set(folder, (names.get(folder) ?? new Set()).add(path.basename(entry).toLowerCase()));
  };
  for (const file of tree.files) add(file.path);
  for (const dir of tree.dirs) add(dir);
  for (const [folder, held] of names) {
    const stable = ['osu!.db', 'osu!.exe', 'songs'].filter((name) => held.has(name)).length;
    if (stable >= 2 || (held.has('client.realm') && held.has('files'))) return folder;
  }
  return null;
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
