import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { isUnreachable } from '../fs/failures.ts';
import { folderContains } from '../inside.ts';
import type { DetectHost } from './detect.ts';
import {
  caseInsensitiveAt,
  insideAny,
  realPathOf,
  realPathOrGiven,
  sameFolder,
} from './folder-overlap.ts';
import { libraryPlaces } from './library-places.ts';
import { PlaceQuestions, within } from './questions.ts';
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

/** Null when `folder` is not there, or is no folder. */
async function listed(folder: string): Promise<Dirent[] | 'unread' | null> {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    return code === 'ENOENT' || code === 'ENOTDIR' ? null : 'unread';
  }
}

/** Null when it is not there; what cannot be read counts as a Songs folder. */
async function looksLikeSongs(folder: string): Promise<boolean | null> {
  const entries = await listed(folder);
  if (entries === null) return null;
  if (entries === 'unread') return true;
  const folders = entries
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .slice(0, MOST_FOLDERS_LOOKED_IN);
  let holding = 0;
  let others = 0;
  for (const { name } of folders) {
    const files = await listed(path.join(folder, name));
    if (files === null) continue;
    if (files === 'unread' || files.some((file) => file.name.toLowerCase().endsWith('.osu'))) {
      holding++;
    } else others++;
  }
  return holding > others;
}

async function isSongsNow(folder: string): Promise<boolean> {
  return (await within(looksLikeSongs(folder), ANSWER_LIMIT_MS, true)) === true;
}

/**
 * Which of the remembered (`known`) folders to look into: those within the library's own folders
 * `own`. Those folders themselves are no Songs folder of osu!, whatever they hold.
 * @internal Exported for tests.
 */
export function mayBeSongs(
  own: readonly string[],
  known: readonly string[],
  ignoresCase: boolean,
): string[] {
  const contains = (a: string, b: string): boolean => folderContains(a, b, ignoresCase);
  return known.filter(
    (songs) =>
      own.some((folder) => contains(folder, songs)) &&
      !own.some((folder) => contains(folder, songs) && contains(songs, folder)),
  );
}

/**
 * Which of `known` may lead into the folders `own` (real paths): all but those and the folders
 * that hold them, whose paths have no link in them. Any other may be a link, or be behind one.
 * @internal Exported for tests.
 */
export function worthAsking(
  own: readonly string[],
  known: readonly string[],
  paths: path.PlatformPath = path,
): string[] {
  return known.filter(
    (songs) => !own.some((folder) => folderContains(songs, folder, false, paths)),
  );
}

// One at a time: any that hangs keeps the library from moving, and leaves the links of the library
// their turns.
const songsAsked = new PlaceQuestions<string | null>(1);

/** Null when that is not known: its drive does not answer in time, or cannot be reached. */
function leadsTo(songs: string): Promise<string | null> {
  const answer = songsAsked.ask(songs, () =>
    realPathOf(songs).catch((error: unknown) =>
      isUnreachable(error) ? null : path.resolve(songs),
    ),
  );
  return within(answer, ANSWER_LIMIT_MS, null);
}

/** Why a library may not move: what is, or may be, among the folders that would. */
export interface OsuWithin {
  problem: 'holdsOsu' | 'songsNoAnswer';
  place: string;
}

/** The remembered (`known`) Songs folders within the library's own folders `own`. */
export async function songsWithin(
  own: readonly string[],
  known: readonly string[],
): Promise<OsuWithin | null> {
  const folders = await Promise.all(own.map(realPathOrGiven));
  const asked = worthAsking(folders, known);
  const leads = await Promise.all(asked.map(leadsTo));
  const songs = leads.filter((lead) => lead !== null);
  const ignoresCase = (await Promise.all(folders.map(caseInsensitiveAt))).includes(true);
  for (const place of mayBeSongs(folders, songs, ignoresCase)) {
    if (await isSongsNow(place)) return { problem: 'holdsOsu', place };
  }
  const unknown = asked.filter((_, i) => leads[i] === null);
  // Not one that only waits for its turn behind another.
  const place = unknown.find((folder) => songsAsked.isAsked(folder)) ?? unknown[0];
  return place === undefined ? null : { problem: 'songsNoAnswer', place };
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
    if (await isSongsNow(songs)) return songs;
  }
  return null;
}

export function knownSongsText(songs: string): string {
  return `${songs}, an osu! Songs folder that was found before`;
}
