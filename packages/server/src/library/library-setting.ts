/**
 * The library folder the user chose, kept in `app-settings.json` in the application's settings
 * folder, and the folder opened at start.
 *
 * The file is `{ "version": 1, "libraryDir": "...", "movedFrom": "..." }`. No `libraryDir` means
 * the default folder. `movedFrom` names the old folder of a move, renamed aside, that is still to
 * be removed (see `library-location.ts`).
 */

import { mkdir, readdir, readFile, rename, rmdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { dataPaths } from '../data-dir.ts';
import { retryWhileLocked } from '../fs/file-locks.ts';
import { caseInsensitiveAt } from '../installs/folder-overlap.ts';
import { isRecord } from '../fs/json-guards.ts';

/** The application settings file in the settings folder. */
export const APP_SETTINGS_FILE = 'app-settings.json';

/** The settings file's format; a file of another version is ignored. */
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
}

/** The name a move gives the old folder `from` while it switches (`<from>.ord-moved-<tag>`). */
export function asideName(from: string, tag: string): string {
  return `${from}${ASIDE_MARKER}${tag}`;
}

/** Whether `folder` is a name {@link asideName} gives (only such folders are ever removed). */
export function isAsideName(folder: string): boolean {
  return /\.ord-moved-[0-9a-f]{8}$/i.test(path.basename(folder));
}

function absoluteOrNull(value: unknown): string | null {
  return typeof value === 'string' && path.isAbsolute(value) ? value : null;
}

/** The settings file `file`; nothing chosen when it is missing or unusable. */
export async function readLibrarySettings(file: string): Promise<LibrarySetting> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return { dir: null, movedFrom: null };
  }
  if (!isRecord(parsed) || parsed.version !== SETTINGS_VERSION) {
    return { dir: null, movedFrom: null };
  }
  const movedFrom = absoluteOrNull(parsed.movedFrom);
  return {
    dir: absoluteOrNull(parsed.libraryDir),
    movedFrom: movedFrom !== null && isAsideName(movedFrom) ? movedFrom : null,
  };
}

/** The folder named in the settings file `file`; null when none is (or the file is unusable). */
export async function readLibrarySetting(file: string): Promise<string | null> {
  return (await readLibrarySettings(file)).dir;
}

/** Saves `setting` in the settings file `file`. */
export async function writeLibrarySetting(file: string, setting: LibrarySetting): Promise<void> {
  const json: Record<string, unknown> = { version: SETTINGS_VERSION };
  if (setting.dir !== null) json.libraryDir = setting.dir;
  if (setting.movedFrom !== null) json.movedFrom = setting.movedFrom;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFileAtomic(file, JSON.stringify(json, null, 2));
}

/** Whether `dir` holds only the empty folders a library makes when it opens (see `dataPaths`). */
export async function isEmptySkeleton(dir: string): Promise<boolean> {
  try {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !SKELETON.has(entry.name)) return false;
      if ((await readdir(path.join(dir, entry.name))).length > 0) return false;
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

export async function isFolder(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

export interface LibraryDirOptions {
  /** `app-settings.json` (see {@link APP_SETTINGS_FILE}). */
  settingsFile: string;
  /** `resolveDataDir`: the default folder, or the fixed one. */
  defaultDir: string;
  /** The folder is fixed by `ORD_DATA_DIR` (see `isDataDirFixed`). */
  fixed: boolean;
  warn: (message: string, error?: unknown) => void;
}

/**
 * The library folder to open: the fixed one, the one the settings name, or the default.
 *
 * A folder the settings name (or the default one) that is missing while a move's renamed-aside
 * copy of it is beside it (the application ended while a failed move was being undone) is
 * renamed back first, also in place of the empty folders a library makes when it opens. A folder the settings name that is not there otherwise (a drive that is
 * not connected, say) is not created: the default folder is used for this run and the setting
 * is kept for the next.
 */
export async function resolveLibraryDir(options: LibraryDirOptions): Promise<string> {
  if (options.fixed) return options.defaultDir;
  const chosen = (await readLibrarySetting(options.settingsFile)) ?? options.defaultDir;
  if (await isFolder(chosen)) {
    // Only the empty folders a library makes when it opens, while the library itself is aside
    // (a run opened the folder after a move failed): the library is renamed back in their place.
    if (await isEmptySkeleton(chosen)) await restoreAside(chosen, options.warn, true);
    return chosen;
  }
  if (await restoreAside(chosen, options.warn, false)) return chosen;
  if (chosen === options.defaultDir) return chosen;
  options.warn('The library folder chosen in the settings is missing; the default one is used.');
  return options.defaultDir;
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
 * one. `folder` is missing, or with `replaceSkeleton` an empty skeleton, which is removed first.
 */
async function restoreAside(
  folder: string,
  warn: LibraryDirOptions['warn'],
  replaceSkeleton: boolean,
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
    if (isAsideOf(name, folder, caseInsensitive) && (await isFolder(candidate))) {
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
