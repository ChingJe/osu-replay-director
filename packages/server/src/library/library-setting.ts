/**
 * The library folder the user chose, kept in `app-settings.json` in the application's settings
 * folder.
 *
 * The file is `{ "version": 1, "libraryDir": "...", "movedFrom": "...", "moveId": "..." }`. No
 * `libraryDir` means the default folder. `movedFrom` names the old folder of a move, renamed
 * aside, that is still to be removed, and `moveId` the record of that move (see
 * `old-library.ts`). `linkedFolders` are the places links of a library lead to that the user
 * confirmed (see `library-entry.ts`).
 */

import type { Dirent } from 'node:fs';
import { mkdir, readdir, rename, rmdir } from 'node:fs/promises';
import path from 'node:path';
import type { LibraryProblem } from '@ord/core';
import { keepCopy } from '../fs/aside.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isFolder } from '../fs/is-folder.ts';
import { dataPaths } from '../data-dir.ts';
import { retryWhileLocked } from '../fs/file-locks.ts';
import { caseInsensitiveAt } from '../installs/folder-overlap.ts';
import { isRecord } from '../fs/json-guards.ts';
import { keepDamaged, readOwnJson, refuseLater } from '../fs/own-json.ts';

/** The application settings file in the settings folder. */
export const APP_SETTINGS_FILE = 'app-settings.json';

const SETTINGS_VERSION = 1;

/**
 * The names of the folders a library makes when it opens (see `dataPaths`). The assets, projects
 * and layout presets folders are not among them: they are made when something is first saved.
 */
const empty = dataPaths('');
const SKELETON = new Set(
  [empty.songs, empty.skins, empty.replays, empty.scratch].map((folder) => path.basename(folder)),
);

/** What a move appends to the name of the old folder it renames aside. */
const ASIDE_MARKER = '.ord-moved-';

/**
 * The waits before retrying a rename of the library folder that a briefly open file refuses (a
 * virus scanner or an indexer looking at a file it holds); about four seconds in all.
 */
export const RENAME_RETRY_DELAYS_MS = [100, 200, 400, 800, 1200, 1200];

/** What the settings file says about the library folder. */
export interface LibrarySetting {
  /** The folder chosen; null for the default one. */
  dir: string | null;
  /** The old folder of a move, renamed aside and not removed yet. */
  movedFrom: string | null;
  /** Absent for a move by an earlier version. */
  moveId?: string;
  linkedFolders?: readonly string[];
}

export function withoutMove({ moveId: _, ...setting }: LibrarySetting): LibrarySetting {
  return { ...setting, movedFrom: null };
}

/** The name a move gives the old folder `from` while it switches (`<from>.ord-moved-<tag>`). */
export function asideName(from: string, tag: string): string {
  return `${from}${ASIDE_MARKER}${tag}`;
}

/** The name the folder `aside` had before {@link asideName} was given to it. */
export function nameBeforeAside(aside: string): string {
  return aside.slice(0, aside.toLowerCase().lastIndexOf(ASIDE_MARKER));
}

/** Whether `folder` is a name {@link asideName} gives (only such folders are ever removed). */
function isAsideName(folder: string): boolean {
  return /\.ord-moved-[0-9a-f]{8}$/i.test(path.basename(folder));
}

function absoluteOrNull(value: unknown): string | null {
  return typeof value === 'string' && path.isAbsolute(value) ? value : null;
}

function parseSetting(parsed: unknown): LibrarySetting | null {
  refuseLater(parsed, SETTINGS_VERSION, 'The file that names your library folder');
  if (!isRecord(parsed) || parsed.version !== SETTINGS_VERSION) return null;
  const movedFrom = absoluteOrNull(parsed.movedFrom);
  const listed = Array.isArray(parsed.linkedFolders) ? parsed.linkedFolders : [];
  const linkedFolders = listed.filter((place): place is string => absoluteOrNull(place) !== null);
  return {
    dir: absoluteOrNull(parsed.libraryDir),
    movedFrom: movedFrom !== null && isAsideName(movedFrom) ? movedFrom : null,
    ...(typeof parsed.moveId === 'string' ? { moveId: parsed.moveId } : {}),
    ...(linkedFolders.length > 0 ? { linkedFolders } : {}),
  };
}

/**
 * Nothing chosen when it is missing or damaged. Throws when it is there and cannot be read, or is
 * of a newer version.
 */
export async function readLibrarySettings(file: string): Promise<LibrarySetting> {
  const read = await readOwnJson(file, parseSetting);
  if (read.state === 'newer') throw read.error;
  return read.state === 'ok' ? read.value : { dir: null, movedFrom: null };
}

export async function readLibrarySetting(file: string): Promise<string | null> {
  return (await readLibrarySettings(file)).dir;
}

export async function writeLibrarySetting(file: string, setting: LibrarySetting): Promise<void> {
  const json: Record<string, unknown> = { version: SETTINGS_VERSION };
  if (setting.dir !== null) json.libraryDir = setting.dir;
  if (setting.movedFrom !== null) json.movedFrom = setting.movedFrom;
  if (setting.moveId !== undefined) json.moveId = setting.moveId;
  if (setting.linkedFolders !== undefined) json.linkedFolders = setting.linkedFolders;
  await mkdir(path.dirname(file), { recursive: true });
  await keepDamaged(file, parseSetting);
  await writeFileAtomic(file, JSON.stringify(json, null, 2));
}

/** A damaged file is left: every start is to say that the library has to be chosen again. */
export async function confirmPlaces(file: string, places: readonly string[]): Promise<void> {
  if ((await readOwnJson(file, parseSetting)).state === 'damaged') return;
  const setting = await readLibrarySettings(file);
  const linkedFolders = [...new Set([...(setting.linkedFolders ?? []), ...places])];
  await writeLibrarySetting(file, { ...setting, linkedFolders });
}

export async function isEmptySkeletonFolder(dir: string, entry: Dirent): Promise<boolean> {
  if (!entry.isDirectory() || !SKELETON.has(entry.name)) return false;
  return readdir(path.join(dir, entry.name)).then(
    (held) => held.length === 0,
    () => false,
  );
}

/** Whether `dir` holds only the empty folders a library makes when it opens (see `dataPaths`). */
export async function isEmptySkeleton(dir: string): Promise<boolean> {
  try {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!(await isEmptySkeletonFolder(dir, entry))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Removes `dir` when it is an empty skeleton (see {@link isEmptySkeleton}); false otherwise. */
async function removeEmptySkeleton(dir: string): Promise<boolean> {
  if (!(await isEmptySkeleton(dir))) return false;
  try {
    // Only empty folders are removed: anything written meanwhile makes this fail.
    for (const name of await readdir(dir)) await rmdir(path.join(dir, name));
    await rmdir(dir);
    return true;
  } catch {
    return false;
  }
}

/**
 * `dir` is null for the default one. A damaged file stays in its place, so that every start finds
 * it damaged until a library is chosen again.
 */
export async function readChoice(
  file: string,
): Promise<{ dir: string | null } | { problem: LibraryProblem; error?: unknown }> {
  try {
    const read = await readOwnJson(file, parseSetting);
    if (read.state === 'newer') return { problem: { kind: 'newer', file } };
    if (read.state === 'damaged') {
      return { problem: { kind: 'damaged', file: await keepCopy(file).catch(() => file) } };
    }
    return { dir: read.state === 'ok' ? read.value.dir : null };
  } catch (error) {
    return { problem: { kind: 'unreadable', file }, error };
  }
}

/**
 * Whether `name` is one {@link asideName} gives the folder `folder`, with or without regard to
 * case (as the file system holding them compares names).
 */
export function isAsideOf(name: string, folder: string, caseInsensitive: boolean): boolean {
  const prefix = path.basename(folder) + ASIDE_MARKER;
  const head = name.slice(0, prefix.length);
  const same = caseInsensitive ? head.toLowerCase() === prefix.toLowerCase() : head === prefix;
  return same && isAsideName(name);
}

/**
 * Renames the one folder a move set aside from `folder` back; false when there is not exactly
 * one that is not in `parts`. `folder` is missing, or with `replaceSkeleton` an empty skeleton, which is removed first.
 */
export async function restoreAside(
  folder: string,
  warn: (message: string, error?: unknown) => void,
  replaceSkeleton: boolean,
  parts: readonly string[],
): Promise<boolean> {
  let names: string[];
  try {
    names = await readdir(path.dirname(folder));
  } catch {
    return false;
  }
  const caseInsensitive = await caseInsensitiveAt(path.dirname(folder));
  const candidates: string[] = [];
  for (const name of names) {
    const candidate = path.join(path.dirname(folder), name);
    if (!isAsideOf(name, folder, caseInsensitive)) continue;
    const isPart = parts.some((part) => path.relative(part, candidate) === '');
    if (!isPart && (await isFolder(candidate))) {
      candidates.push(candidate);
    }
  }
  if (candidates.length !== 1) {
    if (candidates.length > 1) {
      warn(`The library folder ${folder} is missing, and more than one folder could be it.`);
    }
    return false;
  }
  if (replaceSkeleton && !(await removeEmptySkeleton(folder))) {
    warn(`The library folder ${folder} could not be made room for its copy ${candidates[0]}.`);
    return false;
  }
  try {
    await retryWhileLocked(() => rename(candidates[0]!, folder), {
      delaysMs: RENAME_RETRY_DELAYS_MS,
    });
  } catch (error) {
    warn(`The library folder could not be restored from ${candidates[0]}.`, error);
    return false;
  }
  warn(`The library folder was restored from ${candidates[0]}, left by an unfinished move.`);
  return true;
}
