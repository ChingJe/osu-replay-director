/**
 * Where a library folder really keeps its files: any folder of it may be a link to another place,
 * and what is written into it lands there.
 */

import path from 'node:path';
import { dataPaths } from '../data-dir.ts';
import { folderContains } from '../inside.ts';
import { realPathOrGiven } from './folder-overlap.ts';

export interface LibraryPlace {
  /** The folder as the library names it. */
  folder: string;
  /** Where it is, or will be once it is made. */
  real: string;
  /** It is a link that leads out of the library folder. */
  linked: boolean;
}

/** The library folder `root` first, then every folder it keeps its data in, there or not yet. */
export async function libraryPlaces(root: string): Promise<LibraryPlace[]> {
  const realRoot = await realPathOrGiven(root);
  const places: LibraryPlace[] = [{ folder: root, real: realRoot, linked: false }];
  for (const folder of Object.values(dataPaths(root))) {
    if (folder === root) continue;
    const real = await realPathOrGiven(folder);
    places.push({ folder, real, linked: !folderContains(realRoot, real, false) });
  }
  return places;
}

/** Whether the library folder `root` is reached by a link, or one of the folders in it is one. */
export async function leadsElsewhere(root: string): Promise<boolean> {
  const [library, ...folders] = await libraryPlaces(root);
  return library!.real !== path.resolve(root) || folders.some((place) => place.linked);
}
