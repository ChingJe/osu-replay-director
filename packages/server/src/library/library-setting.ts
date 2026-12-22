/**
 * The library folder the user chose, kept in `app-settings.json` in the application's settings
 * folder, and the folder opened at start.
 *
 * The file is `{ "version": 1, "libraryDir": "...", "movedFrom": "..." }`. No `libraryDir` means
 * the default folder. `movedFrom` names the old folder of a move, renamed aside, that is still to
 * be removed (see `library-location.ts`).
 */

import { mkdir, readdir, rename, rmdir } from 'node:fs/promises';
import path from 'node:path';
import type { LibraryProblem, OsuDoubt } from '@ord/core';
import { keepCopy } from '../fs/aside.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isFolder } from '../fs/is-folder.ts';
import { dataPaths } from '../data-dir.ts';
import { retryWhileLocked } from '../fs/file-locks.ts';
import { caseInsensitiveAt } from '../installs/folder-overlap.ts';
import { OrdError } from '../errors.ts';
import { brokenLinkIn } from '../installs/library-places.ts';
import type { LibraryInOsu } from '../installs/osu-folders.ts';
import { LOCAL_SOURCES_FILE } from '../installs/settings.ts';
import { isRecord } from '../fs/json-guards.ts';
import { keepDamaged, readOwnJson } from '../fs/own-json.ts';

/** The application settings file in the settings folder. */
export const APP_SETTINGS_FILE = 'app-settings.json';

/** The settings file's format; a file of another version is taken for a damaged one. */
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
function isAsideName(folder: string): boolean {
  return /\.ord-moved-[0-9a-f]{8}$/i.test(path.basename(folder));
}

function absoluteOrNull(value: unknown): string | null {
  return typeof value === 'string' && path.isAbsolute(value) ? value : null;
}

function parseSetting(parsed: unknown): LibrarySetting | null {
  if (!isRecord(parsed) || parsed.version !== SETTINGS_VERSION) return null;
  const movedFrom = absoluteOrNull(parsed.movedFrom);
  return {
    dir: absoluteOrNull(parsed.libraryDir),
    movedFrom: movedFrom !== null && isAsideName(movedFrom) ? movedFrom : null,
  };
}

/**
 * The settings file `file`; nothing chosen when it is missing or damaged. Throws when it is there
 * and cannot be read (another program holds it).
 */
export async function readLibrarySettings(file: string): Promise<LibrarySetting> {
  const read = await readOwnJson(file, parseSetting);
  return read.state === 'ok' ? read.value : { dir: null, movedFrom: null };
}

/** The folder named in the settings file `file`; null when none is (see {@link readLibrarySettings}). */
export async function readLibrarySetting(file: string): Promise<string | null> {
  return (await readLibrarySettings(file)).dir;
}

/** Saves `setting` in the settings file `file`; a damaged file is kept beside it (`.damaged`). */
export async function writeLibrarySetting(file: string, setting: LibrarySetting): Promise<void> {
  const json: Record<string, unknown> = { version: SETTINGS_VERSION };
  if (setting.dir !== null) json.libraryDir = setting.dir;
  if (setting.movedFrom !== null) json.movedFrom = setting.movedFrom;
  await mkdir(path.dirname(file), { recursive: true });
  await keepDamaged(file, parseSetting);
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

/**
 * The folder the settings file `file` names (null for the default one), or why that cannot be told.
 * A damaged file stays in its place, so that every start finds it damaged until a library is
 * chosen again, and a copy is kept beside it for then.
 */
export async function readChoice(
  file: string,
): Promise<{ dir: string | null } | { problem: LibraryProblem; error?: unknown }> {
  try {
    const read = await readOwnJson(file, parseSetting);
    if (read.state === 'damaged') {
      return { problem: { kind: 'damaged', file: await keepCopy(file).catch(() => file) } };
    }
    return { dir: read.state === 'ok' ? read.value.dir : null };
  } catch (error) {
    return { problem: { kind: 'unreadable', file }, error };
  }
}

/** The folder the settings name, for the start, which goes on without it when they say nothing. */
async function chosenDir({ settingsFile, warn }: LibraryDirOptions): Promise<string | null> {
  const choice = await readChoice(settingsFile);
  if ('dir' in choice) return choice.dir;
  const name = path.basename(settingsFile);
  if (choice.problem.kind === 'damaged') {
    warn(
      `${name} is damaged, so where the library is kept is not known; the default folder is used.`,
    );
  } else {
    warn(`${name} cannot be read, so the default library folder is used.`, choice.error);
  }
  return null;
}

export interface LibraryDirOptions {
  /** `app-settings.json` (see {@link APP_SETTINGS_FILE}). */
  settingsFile: string;
  /** `resolveDataDir`: the default folder, or the fixed one. */
  defaultDir: string;
  /** The folder is fixed by `ORD_DATA_DIR` (see `isDataDirFixed`). */
  fixed: boolean;
  /** How a library folder lies to osu! (`OsuFolders.libraryIn`); clear of it when absent. */
  libraryInOsu?: ((folder: string) => Promise<LibraryInOsu | null>) | undefined;
  warn: (message: string, error?: unknown) => void;
}

/**
 * The library folder to open: the fixed one, the one the settings name, or the default.
 *
 * A folder the settings name (or the default one) that is missing while a move's renamed-aside
 * copy of it is beside it (the application ended while a failed move was being undone) is
 * renamed back first, also in place of the empty folders a library makes when it opens.
 *
 * The folder the settings name is passed over for the default one, with the setting kept, when it
 * is not there (a drive that is not connected, say; it is not created), when a folder of it is a
 * link to such a place, and when it writes among osu!'s own files or that cannot be told
 * (`OsuFolders`). Nothing stands in for the default folder: with such a link in it this throws
 * WRITE_FAILED. A settings file that is damaged or cannot be read is logged, and the default
 * folder is used.
 */
export async function resolveLibraryDir(options: LibraryDirOptions): Promise<string> {
  if (options.fixed) return options.defaultDir;
  const { defaultDir, warn } = options;
  const chosen = await chosenDir(options);
  if (chosen !== null && chosen !== defaultDir) {
    if (!(await openable(chosen, warn))) {
      warn('The library folder chosen in the settings is missing; the default one is used.');
    } else {
      const why = await whyClosed(chosen, options);
      if (why === null) return chosen;
      warn(`The library chosen in the settings is not opened; the default one is used: ${why}`);
    }
  } else {
    await openable(defaultDir, warn);
  }
  const why = await whyClosed(defaultDir, options);
  if (why === null) return defaultDir;
  throw new OrdError('WRITE_FAILED', why);
}

/** What keeps it from being told where osu! is, and what to do while the application does not start. */
const DOUBT_TEXTS: Readonly<Record<OsuDoubt, (osuSettings: string) => string>> = {
  damaged: (osuSettings) =>
    `the settings of the osu! folders, ${osuSettings}, are damaged. Copy your files from the link into a new folder and put it in place of the link, or delete that file if you never chose an osu! folder yourself, then start again.`,
  unreadable: (osuSettings) =>
    `the settings of the osu! folders, ${osuSettings}, cannot be read. Close what uses that file, then start again.`,
  songs: () =>
    'osu! stable keeps its Songs in another folder, which is not known here. Copy your files from the link into a new folder, put it in place of the link, then start again.',
  noAnswer: () =>
    'a place where osu! may be, or the one the link leads to, does not answer. Connect its drive, or replace the link with a folder, then start again.',
};

/** Why the library folder `folder` cannot be opened, for the user; null when it can. */
async function whyClosed(
  folder: string,
  { libraryInOsu, settingsFile }: LibraryDirOptions,
): Promise<string | null> {
  const broken = await brokenLinkIn(folder);
  if (broken !== null) {
    return `The library folder ${broken} is a link to a place that is not there. Connect its drive, or replace the link with a folder, then start again.`;
  }
  const lies = (await libraryInOsu?.(folder)) ?? null;
  if (lies?.kind === 'own') {
    return `The library folder ${lies.folder} leads into an osu! folder, which is never written to. Copy your files from there into a new folder, put it in place of the link, then start again.`;
  }
  if (lies?.kind === 'unknown') {
    const text = DOUBT_TEXTS[lies.why](path.join(path.dirname(settingsFile), LOCAL_SOURCES_FILE));
    return `The library folder ${lies.folder} is a link, and whether it leads into osu! cannot be told: ${text}`;
  }
  return null;
}

/** Whether the library folder `folder` is there, renamed back first when a move left it aside. */
async function openable(folder: string, warn: LibraryDirOptions['warn']): Promise<boolean> {
  if (!(await isFolder(folder))) return restoreAside(folder, warn, false);
  // Only the empty folders a library makes when it opens, while the library itself is aside
  // (a run opened the folder after a move failed): the library is renamed back in their place.
  if (await isEmptySkeleton(folder)) await restoreAside(folder, warn, true);
  return true;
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
