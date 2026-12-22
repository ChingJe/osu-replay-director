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
  folder: string;
  /** `folder` when that cannot be told. */
  real: string;
  /** Also when that cannot be told. */
  linked: boolean;
}

const LINKS_LIMIT_MS = 8000;

/** Never asks where it leads: that may hang. */
async function isLink(folder: string): Promise<boolean> {
  try {
    return (await lstat(folder)).isSymbolicLink();
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    return code !== 'ENOENT' && code !== 'ENOTDIR';
  }
}

export async function hasLinks(root: string): Promise<boolean> {
  return (await Promise.all(Object.values(dataPaths(root)).map(isLink))).includes(true);
}

export async function libraryPlaces(
  root: string,
  inquiry = new Inquiry(LINKS_LIMIT_MS),
): Promise<LibraryPlace[]> {
  const { root: _, ...folders } = dataPaths(root);
  const lead = async (folder: string, link: boolean): Promise<string | null> => {
    if (link) return inquiry.ask(() => realPathOf(folder), null);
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

export async function leadsElsewhere(root: string): Promise<boolean> {
  if (await hasLinks(root)) return true;
  const [library, ...folders] = await libraryPlaces(root);
  return library!.real !== path.resolve(root) || folders.some((place) => place.linked);
}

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
