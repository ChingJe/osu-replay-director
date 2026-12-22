import { lstat, readlink } from 'node:fs/promises';
import path from 'node:path';
import { dataPaths } from '../data-dir.ts';
import type { DataPaths } from '../data-dir.ts';
import { isFolder } from '../fs/is-folder.ts';
import { folderContains } from '../inside.ts';
import { realPathOf, realPathOrGiven } from './folder-overlap.ts';
import { Questions } from './questions.ts';
import type { Ask } from './questions.ts';

export interface LibraryPlace {
  name: keyof DataPaths;
  folder: string;
  real: string;
  outward: boolean;
}

function isLink(folder: string): Promise<boolean> {
  return lstat(folder).then(
    (info) => info.isSymbolicLink(),
    () => false,
  );
}

async function leadsTo(link: string, ask: Ask): Promise<string> {
  const real = await ask<string | null>(() => realPathOf(link), null);
  return real ?? path.resolve(path.dirname(link), await readlink(link));
}

/** The library itself first. */
export async function libraryPlaces(root: string): Promise<LibraryPlace[]> {
  const { root: _, ...folders } = dataPaths(root);
  const realRoot = await realPathOrGiven(root);
  const ask = new Questions().round();
  const places = Object.entries(folders).map(async ([key, folder]): Promise<LibraryPlace> => {
    const name = key as keyof DataPaths;
    // A plain folder is not asked where it leads: some drives do not tell (RAM disks).
    if (!(await isLink(folder))) {
      return { name, folder, real: path.join(realRoot, path.basename(folder)), outward: false };
    }
    const real = await leadsTo(folder, ask);
    return { name, folder, real, outward: !folderContains(realRoot, real, false) };
  });
  return [
    { name: 'root', folder: root, real: realRoot, outward: false },
    ...(await Promise.all(places)),
  ];
}

export async function leadsElsewhere(root: string): Promise<boolean> {
  const places = await libraryPlaces(root);
  return places[0]!.real !== path.resolve(root) || places.some((place) => place.outward);
}

export async function brokenLinkIn(root: string): Promise<string | null> {
  const { songs, skins, replays, scratch } = dataPaths(root);
  const ask = new Questions().round();
  for (const folder of [songs, skins, replays, scratch]) {
    if ((await isLink(folder)) && !(await ask(() => isFolder(folder), false))) return folder;
  }
  return null;
}
