import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { folderContains } from '../inside.ts';
import type { DetectHost } from './detect.ts';
import { insideAny, realPathOrGiven, sameFolder } from './folder-overlap.ts';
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

export interface SongsHolders {
  library: string | undefined;
  /** See {@link personalFolders}. */
  personal: readonly string[];
}

/** Folders that hold all kinds of things, whatever was chosen as Songs. */
export function personalFolders({ homedir, env }: DetectHost): string[] {
  const homes = [homedir, env.OneDrive].filter((folder) => folder !== undefined && folder !== '');
  const names = ['', 'Desktop', 'Documents', 'Downloads'];
  return homes.flatMap((home) => names.map((name) => path.join(home!, name)));
}

/**
 * The Songs folder `songs` as it is remembered. None when the open library writes there: osu! may
 * give it up again, and remembered it would keep the library from being written for good.
 */
export async function songsToRemember(
  songs: string,
  { library, personal }: SongsHolders,
): Promise<string[]> {
  const real = await realPathOrGiven(songs);
  if (path.dirname(real) === real) return [];
  for (const folder of personal) if (await sameFolder(folder, real)) return [];
  return library !== undefined && (await libraryWritesTo(library, real)) ? [] : [real];
}

async function holdsBeatmap(folder: string): Promise<boolean> {
  const files = await readdir(folder).catch(() => null);
  return files === null || files.some((file) => file.toLowerCase().endsWith('.osu'));
}

/** Null when it is not there; what cannot be read counts as a Songs folder. */
async function looksLikeSongs(folder: string): Promise<boolean | null> {
  let entries: Dirent[];
  try {
    entries = await readdir(folder, { withFileTypes: true });
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    return code === 'ENOENT' || code === 'ENOTDIR' ? null : true;
  }
  const folders = entries
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .slice(0, MOST_FOLDERS_LOOKED_IN);
  let holding = 0;
  for (const { name } of folders) if (await holdsBeatmap(path.join(folder, name))) holding++;
  return holding * 2 > folders.length;
}

/** What to remember of `songs`, which is no longer chosen: nothing for one named by mistake. */
export async function songsLeft(songs: string, holders: SongsHolders): Promise<string[]> {
  if (holders.personal.includes(path.resolve(songs))) return [];
  const look = async (): Promise<string[]> =>
    (await looksLikeSongs(songs)) === false ? [] : songsToRemember(songs, holders);
  return within(look(), ANSWER_LIMIT_MS, [songs]);
}

/**
 * The folder of `known` that holds `real` (a real path) and is a Songs folder still: one named by
 * mistake, or used for other things since, must not stay closed. Its disk is asked only when the
 * paths say that it holds `real`, as one that is away would hold up every other question.
 */
export async function knownSongsHolding(
  known: readonly string[],
  real: string,
  ignoresCase: () => Promise<boolean>,
): Promise<string | null> {
  if (known.length === 0) return null;
  const caseInsensitive = await ignoresCase();
  for (const songs of known) {
    if (!folderContains(songs, real, caseInsensitive)) continue;
    if (await within(looksLikeSongs(songs), ANSWER_LIMIT_MS, true)) return songs;
  }
  return null;
}

export function knownSongsText(songs: string): string {
  return `${songs}, an osu! Songs folder that was found before`;
}
