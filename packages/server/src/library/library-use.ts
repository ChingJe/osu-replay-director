/**
 * Checking that a folder can be used as the existing library folder (`library.checkUse`): it
 * must already be a library (made by this application, on this computer or another), and must
 * not overlap the other folders the application keeps apart. Changes nothing.
 */

import { readdir, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { CHOOSE_OSU_AGAIN } from '@ord/core';
import type { UseCheck, UseProblem } from '@ord/core';
import { folderContains } from '../inside.ts';
import {
  caseInsensitiveAt,
  overlapsAny,
  realPathOf,
  sameFolder,
} from '../installs/folder-overlap.ts';
import { libraryPlaces } from '../installs/library-places.ts';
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
  knownSongs: 'The library cannot be inside an osu! Songs folder that was found before.',
  chooseOsu: CHOOSE_OSU_AGAIN,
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

export async function anyLibraryFolder(
  root: string,
  isOsu: (folder: string) => Promise<boolean>,
): Promise<boolean> {
  const [library, ...folders] = await libraryPlaces(root);
  if (await isOsu(library!.folder)) return true;
  for (const { real, outward } of folders) if (outward && (await isOsu(real))) return true;
  return false;
}

/** What {@link checkUse} needs to know of the application. */
export interface UseContext {
  /** The library folder is fixed (`ORD_DATA_DIR`). */
  fixed: boolean;
  /** The library folder in use. */
  libraryPath: string;
  cacheDir: string;
  overlapsOsu(folder: string): Promise<boolean>;
  knownSongsAt?: ((folder: string) => Promise<string | null>) | undefined;
  mustChooseOsu?: (() => Promise<boolean>) | undefined;
}

/** The check of `target` (absolute and normalised); the first problem is the one reported. */
export async function checkUse(target: string, context: UseContext): Promise<UseCheck> {
  const holds = { songs: 0, skins: 0, replays: 0, projects: 0, layoutPresets: 0 };
  const answer = (problem: UseProblem | null): UseCheck => ({ target, problem, holds });
  if (context.fixed) return answer('fixed');
  if (await sameFolder(target, context.libraryPath).catch(() => false)) return answer('same');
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
  let songs: string | null = null;
  const inKnownSongs = async (folder: string): Promise<boolean> => {
    songs = (await context.knownSongsAt?.(folder)) ?? null;
    return songs !== null;
  };
  if (await anyLibraryFolder(target, inKnownSongs))
    return { ...answer('knownSongs'), place: songs! };
  if (await anyLibraryFolder(target, (folder) => context.overlapsOsu(folder)))
    return answer('overlapsOsu');
  if (await context.mustChooseOsu?.()) return answer('chooseOsu');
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
