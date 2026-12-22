/**
 * Checking that a folder can be used as the existing library folder (`library.checkUse`): it
 * must already be a library (made by this application, on this computer or another), and must
 * not overlap the other folders the application keeps apart. Changes nothing.
 */

import { readdir, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import type { UseCheck, UseProblem } from '@ord/core';
import { folderContains } from '../inside.ts';
import { caseInsensitiveAt, overlapsAny, realPathOf } from '../installs/folder-overlap.ts';
import { dataPaths } from '../data-dir.ts';
import { isFolder } from '../fs/is-folder.ts';

export const USE_PROBLEM_MESSAGES: Readonly<Record<UseProblem, string>> = {
  fixed: 'The library folder is fixed and cannot be changed.',
  same: 'That is the library folder already in use.',
  notFolder: 'That is not a folder.',
  unreadable: 'That folder cannot be read.',
  notLibrary:
    'That folder is not a library: it lacks the songs, skins and replays folders a library has.',
  overlapsOsu: 'The library cannot be inside an osu! folder, or hold one.',
  overlapsCache: 'The library cannot overlap the application’s cache folder.',
  overlapsLibrary: 'That folder is inside the library in use, or holds it.',
};

/** How many entries of `folder` `accept` takes; zero when it cannot be read. */
async function countEntries(folder: string, accept: (entry: Dirent) => boolean): Promise<number> {
  try {
    return (await readdir(folder, { withFileTypes: true })).filter(accept).length;
  } catch {
    return 0;
  }
}

/**
 * Whether `isOsu` holds for the library folder `root` or for the real place of any folder it
 * keeps its data in, there already or made later: each may be a link to another place.
 */
export async function anyLibraryFolder(
  root: string,
  isOsu: (folder: string) => Promise<boolean>,
): Promise<boolean> {
  if (await isOsu(root)) return true;
  const realRoot = await realPathOf(root);
  for (const folder of Object.values(dataPaths(root))) {
    // A link that leads round in a circle holds nothing and cannot be written to.
    const real = await realPathOf(folder).catch(() => realRoot);
    if (!folderContains(realRoot, real, false) && (await isOsu(real))) return true;
  }
  return false;
}

/** What {@link checkUse} needs to know of the application. */
export interface UseContext {
  /** The library folder is fixed (`ORD_DATA_DIR`). */
  fixed: boolean;
  /** The library folder in use. */
  libraryPath: string;
  cacheDir: string;
  /** Whether a folder overlaps an osu! folder (`OsuFolders`). */
  overlapsOsu(folder: string): Promise<boolean>;
  /** Whether two paths are the same folder (links and case resolved). */
  same(a: string, b: string): Promise<boolean>;
}

/** The check of `target` (absolute and normalised); the first problem is the one reported. */
export async function checkUse(target: string, context: UseContext): Promise<UseCheck> {
  const holds = { songs: 0, skins: 0, replays: 0, projects: 0, layoutPresets: 0 };
  const answer = (problem: UseProblem | null): UseCheck => ({ target, problem, holds });
  if (context.fixed) return answer('fixed');
  if (await context.same(target, context.libraryPath).catch(() => false)) return answer('same');
  const info = await stat(target).catch(() => null);
  if (info === null || !info.isDirectory()) return answer('notFolder');
  try {
    await readdir(target);
  } catch {
    return answer('unreadable');
  }
  // A library folder always has these folders; one that lacks them is not a library.
  const inside = dataPaths(target);
  for (const folder of [inside.songs, inside.skins, inside.replays]) {
    if (!(await isFolder(folder))) return answer('notLibrary');
  }
  if (await anyLibraryFolder(target, (folder) => context.overlapsOsu(folder)))
    return answer('overlapsOsu');
  if (await overlapsAny([target], context.cacheDir)) return answer('overlapsCache');
  const [realLibrary, realTarget] = await Promise.all([
    realPathOf(context.libraryPath),
    realPathOf(target),
  ]);
  const caseInsensitive =
    (await caseInsensitiveAt(realLibrary)) || (await caseInsensitiveAt(realTarget));
  if (
    folderContains(realLibrary, realTarget, caseInsensitive) ||
    folderContains(realTarget, realLibrary, caseInsensitive)
  ) {
    return answer('overlapsLibrary');
  }
  const folders = (folder: string) => countEntries(folder, (e) => e.isDirectory());
  const files = (folder: string, extension: string) =>
    countEntries(folder, (e) => e.isFile() && e.name.endsWith(extension));
  holds.songs = await folders(inside.songs);
  holds.skins = await folders(inside.skins);
  holds.replays = await files(inside.replays, '.osr');
  holds.projects = await files(inside.projects, '.json');
  holds.layoutPresets = await files(inside.layoutPresets, '.json');
  return answer(null);
}
