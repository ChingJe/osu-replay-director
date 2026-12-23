/**
 * The file-system questions a library move asks: what a folder holds, whether a target can be
 * made and written, and how much room its drive has.
 */

import { randomUUID } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { lstat, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dataPaths } from '../data-dir.ts';
import { existingAncestor } from '../fs/free-space.ts';
import { caseInsensitiveAt } from '../installs/folder-overlap.ts';
import { isEmptySkeletonFolder } from './library-setting.ts';
import { isWriteCheck, ownName, writeCheckName, writtenName } from './own-names.ts';

/** What a library folder holds of the application's own (see `ownName`), relative to it. */
export interface Tree {
  /** Every folder below the root (not the root), parents before their children. */
  dirs: string[];
  files: { path: string; size: number }[];
  /** What they lead to is not in `files`. */
  links: string[];
  bytes: number;
  /** The other entries of the root, which are not looked into. */
  others: string[];
}

/** `songs/<Songs folder>/<beatmap set>/<file>.osu`. */
const SONGS_FILE_DEPTH = 4;

function byName(a: Dirent, b: Dirent): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

export async function ignoresCaseIn(library: string): Promise<boolean> {
  return caseInsensitiveAt(dataPaths(library).songs);
}

/**
 * The application's own files in the library folder `root`. A link counts as what it points to
 * when that is a file; other links are listed and not followed (what they point to is not the
 * library's to copy or remove).
 */
export async function readTree(root: string): Promise<Tree> {
  const tree: Tree = { dirs: [], files: [], links: [], bytes: 0, others: [] };
  const ignoresCase = await ignoresCaseIn(root);
  const walk = async (relative: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(root, relative), { withFileTypes: true });
    } catch (error) {
      if (relative === '' && (error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    entries.sort(byName);
    for (const entry of entries) {
      const name = relative === '' ? ownName(entry, ignoresCase) : entry.name;
      if (name === null) {
        tree.others.push(entry.name);
        continue;
      }
      const child = path.join(relative, name);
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
 * The first entry of `folder` that has a name of the application's, whatever it is; the empty
 * folders a library makes when it opens do not count, nor does what a copy of `copied` made.
 */
export async function ownNameIn(folder: string, copied?: Tree): Promise<string | null> {
  const made = new Set([
    ...(copied?.dirs ?? []),
    ...(copied?.files ?? []).map((file) => file.path),
  ]);
  const entries = (await readdir(folder, { withFileTypes: true })).sort(byName);
  const names = new Set(entries.map(({ name }) => name));
  for (const entry of entries) {
    const written = writtenName(entry.name, true);
    if (written === null || made.has(entry.name)) continue;
    if (copied !== undefined && isWriteCheck(entry.name)) continue;
    if (await isEmptySkeletonFolder(folder, entry)) continue;
    if (written === entry.name) return entry.name;
    // In other letters: only the folder itself tells whether the two are one name.
    const isOne =
      !names.has(written) &&
      (await lstat(path.join(folder, written)).then(
        () => true,
        () => false,
      ));
    if (isOne) return entry.name;
  }
  return null;
}

/** The osu! folder among the application's own folders, or the library folder itself. */
export function osuInTree(tree: Tree): string | null {
  const names = new Map<string, Set<string>>();
  const add = (entry: string): void => {
    const folder = path.dirname(entry);
    names.set(folder, (names.get(folder) ?? new Set()).add(path.basename(entry).toLowerCase()));
  };
  for (const file of tree.files) add(file.path);
  for (const entry of [...tree.dirs, ...tree.others]) add(entry);
  for (const [folder, held] of names) {
    const stable = ['osu!.db', 'osu!.exe', 'songs'].filter((name) => held.has(name)).length;
    if (stable >= 2 || (held.has('client.realm') && held.has('files'))) return folder;
  }
  return null;
}

/**
 * Whether a folder below the application's own ones can be a Songs folder of osu!, which holds
 * folders with beatmaps. An imported set lies one level too high for that.
 */
export function mayHoldSongs({ dirs, files, links }: Tree): boolean {
  if (links.length > 0) return true;
  const entries = [...dirs, ...files.map((file) => file.path)];
  return entries.some(
    (entry) => /\.osu$/i.test(entry) && entry.split(path.sep).length >= SONGS_FILE_DEPTH,
  );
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
  const probe = path.join(dir, writeCheckName(randomUUID()));
  try {
    await writeFile(probe, '');
  } catch {
    return false;
  }
  await unlink(probe).catch(() => {});
  return true;
}
