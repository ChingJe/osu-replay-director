// The one place where a library move removes files and folders of the user.

import { lstat, realpath, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { printPair, sameContents, samePair } from './file-print.ts';
import type { PairPrint } from './file-print.ts';

export interface Place {
  folder: string;
  /** Its real path when the move began; null when that could not be told, and nothing goes. */
  real: string | null;
}

export type KeptBecause =
  /** A link leads out of the place, or the place itself is another folder. */
  | 'it is not where it was made'
  | 'there is no other copy of it'
  | 'it or the other copy has changed'
  | 'the other copy differs';

export async function placeAt(folder: string): Promise<Place> {
  return { folder, real: await realpath(folder).catch(() => null) };
}

/** Where `place` is once its folder has the new name `folder` beside the old one. */
export async function placeRenamed(place: Place, folder: string): Promise<Place> {
  const { real } = place;
  // Renaming a link leaves the folder it leads to where it is.
  const isLink = (await lstat(place.folder)).isSymbolicLink();
  const renamed = real === null || isLink ? real : besideIt(real, folder);
  return { folder, real: renamed };
}

function besideIt(real: string, folder: string): string {
  return path.join(path.dirname(real), path.basename(folder));
}

async function isIn(place: Place, folder: string): Promise<boolean> {
  if (place.real === null) return false;
  const real = await realpath(path.join(place.folder, folder)).catch(() => null);
  // `relative` compares without case on Windows.
  return real !== null && path.relative(path.join(place.real, folder), real) === '';
}

/**
 * Removes the file `name` of `doomed` when `keeper` holds the same; null, or why it stays.
 * `compared` is how the two were (doomed first) when their contents were compared; those are
 * compared again without it, and with `again`. Rejects when the system refuses.
 */
export async function removeTwin(
  name: string,
  { doomed, keeper }: { doomed: Place; keeper: Place },
  { compared, again }: { compared: PairPrint | null; again: boolean },
): Promise<KeptBecause | null> {
  const files = [path.join(doomed.folder, name), path.join(keeper.folder, name)] as const;
  const folder = path.dirname(name);
  const look = async (): Promise<PairPrint | KeptBecause> => {
    const inPlace = (await isIn(doomed, folder)) && (await isIn(keeper, folder));
    if (!inPlace) return 'it is not where it was made';
    return (await printPair(...files)) ?? 'there is no other copy of it';
  };
  let now = await look();
  if (typeof now === 'string') return now;
  if (compared !== null && !samePair(compared, now)) return 'it or the other copy has changed';
  if (compared === null || again) {
    if (!(await sameContents(...files))) return 'the other copy differs';
    const before = now;
    now = await look();
    if (typeof now === 'string') return now;
    if (!samePair(before, now)) return 'it or the other copy has changed';
  }
  await unlink(files[0]);
  return null;
}

/**
 * Removes the empty folder `name` of `place` ('' for the place itself). False for one that is not
 * where it was made, or is a link: Windows removes a junction as it does an empty folder.
 */
export async function removeEmptyFolder(name: string, place: Place): Promise<boolean> {
  const folder = path.join(place.folder, name);
  if (!(await isIn(place, name)) || !(await lstat(folder)).isDirectory()) return false;
  await rmdir(folder);
  return true;
}
