import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { insideAny, realPathOrGiven } from './folder-overlap.ts';
import { libraryPlaces } from './library-places.ts';
import { within } from './questions.ts';
import type { LocalSourceSettings } from './settings.ts';

const ANSWER_LIMIT_MS = 1500;
const MOST_FOLDERS_LOOKED_IN = 50;

export function withKnownSongs(
  settings: LocalSourceSettings,
  songs: readonly string[] = [],
): LocalSourceSettings {
  const known = settings.knownSongs ?? [];
  const added = songs.filter((folder) => !known.includes(folder));
  return added.length === 0 ? settings : { ...settings, knownSongs: [...known, ...added] };
}

async function libraryWritesTo(library: string, songs: string): Promise<boolean> {
  const places = await libraryPlaces(library);
  const all = places.map(({ real }) => real);
  if (await insideAny(all, songs)) return true;
  for (const { outward, real } of places) {
    if (outward && (await insideAny([songs], real))) return true;
  }
  return false;
}

/**
 * The Songs folder `songs` as it is remembered. None when the open library writes there: osu! may
 * give it up again, and remembered it would keep the library from being written for good.
 */
export async function songsToRemember(
  songs: string,
  library: string | undefined,
): Promise<string[]> {
  const real = await realPathOrGiven(songs);
  return library !== undefined && (await libraryWritesTo(library, real)) ? [] : [real];
}

async function readable(folder: string): Promise<string[] | null> {
  return readdir(folder).catch(() => null);
}

/** False only when it was looked in: one that cannot be read may be on a drive that is away. */
async function mayHoldBeatmaps(songs: string): Promise<boolean> {
  const names = await readable(songs);
  if (names === null) return true;
  for (const name of names.slice(0, MOST_FOLDERS_LOOKED_IN)) {
    const files = (await readable(path.join(songs, name))) ?? [];
    if (files.some((file) => file.toLowerCase().endsWith('.osu'))) return true;
  }
  return false;
}

/** What to remember of `songs`, which is no longer chosen: nothing for one named by mistake. */
export function songsLeft(songs: string, library: string | undefined): Promise<string[]> {
  const look = async (): Promise<string[]> =>
    (await mayHoldBeatmaps(songs)) ? songsToRemember(songs, library) : [];
  return within(look(), ANSWER_LIMIT_MS, [songs]);
}
