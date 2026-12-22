/**
 * Where a library folder really keeps its files: any folder of it may be a link to another place,
 * and what is written into it lands there.
 */

import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { dataPaths } from '../data-dir.ts';
import type { DataPaths } from '../data-dir.ts';
import { isFolder } from '../fs/is-folder.ts';
import { folderContains } from '../inside.ts';
import { realPathOf, realPathOrGiven } from './folder-overlap.ts';
import { Inquiry } from './inquiry.ts';

export interface LibraryPlace {
  name: keyof DataPaths;
  /** The folder as the library names it. */
  folder: string;
  /** Where it is, or will be once it is made; `folder` when that cannot be told. */
  real: string;
  /** It leads out of the library folder (the library folder itself: it is a link), or may do so. */
  linked: boolean;
}

/** How long the links of a library are given to say where they lead, ms. */
const LINKS_LIMIT_MS = 8000;

/** Whether `folder` is a link, or it cannot be told; where it leads is not asked. */
async function isLink(folder: string): Promise<boolean> {
  try {
    return (await lstat(folder)).isSymbolicLink();
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    return code !== 'ENOENT' && code !== 'ENOTDIR';
  }
}

/** Whether the library folder `root` or a folder in it is a link (see {@link isLink}). */
export async function hasLinks(root: string): Promise<boolean> {
  return (await Promise.all(Object.values(dataPaths(root)).map(isLink))).includes(true);
}

/**
 * The library folder `root` first, then every folder it keeps its data in, there or not yet. Where
 * its links lead is asked through `inquiry`.
 */
export async function libraryPlaces(
  root: string,
  inquiry = new Inquiry(LINKS_LIMIT_MS),
): Promise<LibraryPlace[]> {
  const { root: _, ...folders } = dataPaths(root);
  /** The real path of `folder`; null when it cannot be told. */
  const lead = async (folder: string, link: boolean): Promise<string | null> => {
    if (link) return inquiry.ask(() => realPathOf(folder), null);
    // As near as the library itself, which is about to be opened: no question of its own.
    return realPathOf(folder).catch(() => {
      inquiry.note('noAnswer');
      return null;
    });
  };
  const rootLink = await isLink(root);
  const realRoot = rootLink
    ? ((await lead(root, true)) ?? path.resolve(root))
    : await realPathOrGiven(root);
  const places = Object.entries(folders).map(async ([name, folder]): Promise<LibraryPlace> => {
    const real = await lead(folder, await isLink(folder));
    return {
      name: name as keyof DataPaths,
      folder,
      real: real ?? path.resolve(folder),
      linked: real === null || !folderContains(realRoot, real, false),
    };
  });
  return [
    { name: 'root', folder: root, real: realRoot, linked: rootLink },
    ...(await Promise.all(places)),
  ];
}

/** Whether the library folder `root` is reached by a link, or a folder in it is one. */
export async function leadsElsewhere(root: string): Promise<boolean> {
  if (await hasLinks(root)) return true;
  const [library, ...folders] = await libraryPlaces(root);
  return library!.real !== path.resolve(root) || folders.some((place) => place.linked);
}

/**
 * A folder of the library `root` that is a link to a place that is not there (its drive is not
 * connected, say), of those without which a library cannot be opened; null when there is none.
 */
export async function brokenLinkIn(root: string): Promise<string | null> {
  const { songs, skins, replays, scratch } = dataPaths(root);
  const inquiry = new Inquiry(LINKS_LIMIT_MS);
  for (const folder of [songs, skins, replays, scratch]) {
    if (!(await isLink(folder))) continue;
    // One that does not answer is for `OsuFolders.libraryIn` to tell of.
    if (!(await inquiry.ask(() => isFolder(folder), true))) return folder;
  }
  return null;
}
