/**
 * Where the library folder is (the imported beatmap sets, skins and replays), and moving it.
 *
 * The folder the user chose is kept in `app-settings.json` in the application's settings folder
 * (`{ "version": 1, "libraryDir": "..." }`; no `libraryDir` means the default folder).
 * `ORD_DATA_DIR` fixes the folder instead (tests, portable setups): it cannot be moved then.
 *
 * A move copies every file to the new folder and checks each copy (size and SHA-256), then
 * switches: the old folder is first renamed aside, which on Windows fails while any file in it
 * is open (nothing has moved then), the setting is written and the library opens the new
 * folder. Only then are the old files removed. Whatever fails before the switch is complete
 * removes the copy and leaves the setting, the old folder and the library as they were; if the
 * application ends during a move, the setting still names the old folder and the new one holds
 * an incomplete copy, which the user can delete.
 */

import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { Dirent } from 'node:fs';
import {
  constants,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  stat,
  statfs,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import type { LibraryLocation, MoveCheck, MoveProblem, MoveProgress } from '@ord/core';
import { writeFileAtomic } from './atomic-write.ts';
import type { DataPaths } from './data-dir.ts';
import { OrdError } from './errors.ts';
import { isLockError, retryWhileLocked } from './file-locks.ts';
import {
  caseInsensitiveAt,
  folderContains,
  overlapsAny,
  realPathOf,
} from './installs/folder-overlap.ts';
import { isRecord } from './json-guards.ts';
import type { LibraryService } from './library.ts';

/** The application settings file in the settings folder. */
export const APP_SETTINGS_FILE = 'app-settings.json';

/** The settings file's format; a file of another version is ignored. */
const SETTINGS_VERSION = 1;

/**
 * The waits before retrying a rename of the library folder that a briefly open file refuses (a
 * virus scanner or an indexer looking at a file it holds); about four seconds in all.
 */
const RENAME_RETRY_DELAYS_MS = [100, 200, 400, 800, 1200, 1200];

/** At most one progress report per this many milliseconds (and one at the end of each phase). */
const PROGRESS_INTERVAL_MS = 100;

/** The folder named in the settings file `file`; null when none is (or the file is unusable). */
export async function readLibrarySetting(file: string): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== SETTINGS_VERSION) return null;
  const { libraryDir } = parsed;
  return typeof libraryDir === 'string' && path.isAbsolute(libraryDir) ? libraryDir : null;
}

/** Saves the library folder `dir` (null: the default one) in the settings file `file`. */
async function writeLibrarySetting(file: string, dir: string | null): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const json =
    dir === null ? { version: SETTINGS_VERSION } : { version: SETTINGS_VERSION, libraryDir: dir };
  await writeFileAtomic(file, JSON.stringify(json, null, 2));
}

async function isFolder(dir: string): Promise<boolean> {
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
 * The library folder to open: the fixed one, the one the settings name, or the default. A
 * folder the settings name that is not there (a drive that is not connected, say) is not
 * created: the default folder is used for this run and the setting is kept for the next.
 */
export async function resolveLibraryDir(options: LibraryDirOptions): Promise<string> {
  if (options.fixed) return options.defaultDir;
  const chosen = await readLibrarySetting(options.settingsFile);
  if (chosen === null) return options.defaultDir;
  if (await isFolder(chosen)) return chosen;
  options.warn('The library folder chosen in the settings is missing; the default one is used.');
  return options.defaultDir;
}

/** The files of a folder, relative to it, and their sizes. */
interface Tree {
  /** Every folder below the root (not the root), parents before their children. */
  dirs: string[];
  files: { path: string; size: number }[];
  bytes: number;
}

/**
 * Every file below `root`. A link counts as what it points to when that is a file; links to
 * folders are not followed (what they point to is not the library's).
 */
async function readTree(root: string): Promise<Tree> {
  const tree: Tree = { dirs: [], files: [], bytes: 0 };
  const walk = async (relative: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(root, relative), { withFileTypes: true });
    } catch (error) {
      if (relative === '' && (error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        tree.dirs.push(child);
        await walk(child);
        continue;
      }
      // Follows a link (to count what it points to); a link to a folder is not a file.
      const info = await stat(path.join(root, child)).catch(() => null);
      if (!info?.isFile()) continue;
      tree.files.push({ path: child, size: info.size });
      tree.bytes += info.size;
    }
  };
  await walk('');
  return tree;
}

/** The deepest folder of `target` and its parents that exists; null when none does. */
async function existingAncestor(target: string): Promise<string | null> {
  let current = target;
  for (;;) {
    if (await isFolder(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/** Free space on the drive of `target` (or of the folder that would hold it), bytes. */
async function freeSpace(target: string): Promise<number | null> {
  const dir = await existingAncestor(target);
  if (dir === null) return null;
  try {
    const info = await statfs(dir);
    return info.bavail * info.bsize;
  } catch {
    return null;
  }
}

/** Whether a file can be created in `target` (or in the folder that would hold it). */
async function isWritable(target: string): Promise<boolean> {
  const dir = await existingAncestor(target);
  if (dir === null) return false;
  const probe = path.join(dir, `.ord-write-check-${randomUUID()}`);
  try {
    await writeFile(probe, '');
  } catch {
    return false;
  }
  await unlink(probe).catch(() => {});
  return true;
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** The error a move fails with when `library.checkMove` reports `problem`. */
function problemError(problem: MoveProblem): OrdError {
  switch (problem) {
    case 'notEmpty':
      return new OrdError('TARGET_NOT_EMPTY', 'The folder is not empty.');
    case 'noSpace':
      return new OrdError('NO_SPACE', 'The drive has too little free space for the library.');
    case 'fixed':
      return new OrdError('BAD_REQUEST', 'The library folder is fixed and cannot be moved.');
    default:
      return new OrdError('BAD_REQUEST', 'The library cannot be moved to this folder.');
  }
}

/** What a failure of a move step means for the user. */
function moveError(error: unknown): unknown {
  if (error instanceof OrdError) return error;
  if (isLockError(error)) {
    return new OrdError(
      'IN_USE',
      'A file of the library is in use, so nothing was moved. Close what uses it and try again.',
      error,
    );
  }
  if ((error as NodeJS.ErrnoException).code === 'ENOSPC') {
    return new OrdError('NO_SPACE', 'The drive ran out of space; nothing was moved.', error);
  }
  return error;
}

/** Paces the progress of one phase (see `MoveProgress`). */
class PhaseReporter {
  #done = 0;
  #bytes = 0;
  #last = Number.NEGATIVE_INFINITY;
  readonly #phase: MoveProgress['phase'];
  readonly #total: number;
  readonly #totalBytes: number;
  readonly #listener: (progress: MoveProgress) => void;

  constructor(
    phase: MoveProgress['phase'],
    total: number,
    totalBytes: number,
    listener: (progress: MoveProgress) => void,
  ) {
    this.#phase = phase;
    this.#total = total;
    this.#totalBytes = totalBytes;
    this.#listener = listener;
  }

  /** One more file of `size` bytes. */
  step(size: number): void {
    this.#done++;
    this.#bytes += size;
    const now = performance.now();
    if (this.#done < this.#total && now - this.#last < PROGRESS_INTERVAL_MS) return;
    this.#last = now;
    this.#send();
  }

  /** The phase ended. */
  end(): void {
    if (this.#done === this.#total && this.#total > 0) return;
    this.#send();
  }

  #send(): void {
    this.#listener({
      phase: this.#phase,
      done: this.#done,
      total: this.#total,
      bytes: this.#bytes,
      totalBytes: this.#totalBytes,
    });
  }
}

/** The steps of a move, for {@link LibraryLocationOptions.beforeStep}. */
export type MoveStep =
  | 'copy'
  | 'verify'
  | 'switch'
  | 'settings'
  | 'reopen'
  | 'remove'
  /** Undoing a failed switch: renaming the old folder back (each attempt), restoring the setting. */
  | 'restore'
  | 'revert';

export interface LibraryLocationOptions {
  /** The library, whose folder this moves. */
  library: LibraryService;
  /** `app-settings.json` (see {@link APP_SETTINGS_FILE}). */
  settingsFile: string;
  /** The folder used when the user chose none (with `fixed`: the folder `ORD_DATA_DIR` names). */
  defaultDir: string;
  fixed: boolean;
  /** The application's cache folder, which the library must keep clear of. */
  cacheDir: string;
  /** The folders read from the local osu! installations, which the library must keep clear of. */
  osuFolders(): Promise<string[]>;
  /** The library opened the new folder `paths` (a move switched). */
  onSwitch(paths: DataPaths): void;
  onProgress(progress: MoveProgress): void;
  warn: (message: string, error?: unknown) => void;
  /** For tests: the free space of the drive of a folder (default: what the system says). */
  freeSpace?: (folder: string) => Promise<number | null>;
  /** For tests: runs before each step (with the file for `copy`, `verify` and `remove`). */
  beforeStep?: (step: MoveStep, file?: string) => void | Promise<void>;
}

/**
 * The library folder's location: what `library.location`, `library.checkMove`, `library.move`
 * and `library.resetLocation` answer (see those channels).
 */
export class LibraryLocationService {
  readonly #options: LibraryLocationOptions;
  #moving = false;

  constructor(options: LibraryLocationOptions) {
    this.#options = options;
  }

  /** The library folder in use. */
  get path(): string {
    return this.#options.library.dataDir();
  }

  /** A move is running (the channels that change or list the library refuse meanwhile). */
  get moving(): boolean {
    return this.#moving;
  }

  async location(): Promise<LibraryLocation> {
    const { defaultDir, fixed } = this.#options;
    const current = this.path;
    const tree = await readTree(current);
    return {
      path: current,
      defaultPath: defaultDir,
      isDefault: await this.#same(current, defaultDir),
      fixed,
      files: tree.files.length,
      bytes: tree.bytes,
    };
  }

  /** See `library.checkMove`. */
  async checkMove(target: string): Promise<MoveCheck> {
    const resolved = normaliseTarget(target);
    const tree = await readTree(this.path);
    const freeBytes = await (this.#options.freeSpace ?? freeSpace)(resolved);
    return {
      target: resolved,
      problem: await this.#problemOf(resolved, tree.bytes, freeBytes),
      files: tree.files.length,
      bytes: tree.bytes,
      freeBytes,
    };
  }

  /** See `library.move`. */
  move(target: string): Promise<LibraryLocation> {
    return this.#moveTo(normaliseTarget(target));
  }

  /** See `library.resetLocation`. */
  async resetLocation(): Promise<LibraryLocation> {
    if (!this.#options.fixed && (await this.#same(this.path, this.#options.defaultDir))) {
      return this.location();
    }
    return this.#moveTo(this.#options.defaultDir);
  }

  async #same(a: string, b: string): Promise<boolean> {
    const [realA, realB] = await Promise.all([realPathOf(a), realPathOf(b)]);
    const caseInsensitive = (await caseInsensitiveAt(realA)) || (await caseInsensitiveAt(realB));
    return (
      folderContains(realA, realB, caseInsensitive) && folderContains(realB, realA, caseInsensitive)
    );
  }

  /** The first problem of moving the library to `target` (see `MoveProblem` for the order). */
  async #problemOf(
    target: string,
    bytes: number,
    freeBytes: number | null,
  ): Promise<MoveProblem | null> {
    if (this.#options.fixed) return 'fixed';
    const [realTarget, realLibrary] = await Promise.all([
      realPathOf(target),
      realPathOf(this.path),
    ]);
    const caseInsensitive =
      (await caseInsensitiveAt(realLibrary)) || (await caseInsensitiveAt(realTarget));
    const inLibrary = folderContains(realLibrary, realTarget, caseInsensitive);
    const holdsLibrary = folderContains(realTarget, realLibrary, caseInsensitive);
    if (inLibrary && holdsLibrary) return 'same';
    if (inLibrary) return 'insideLibrary';
    if (holdsLibrary) return 'containsLibrary';
    if (await overlapsAny(await this.#options.osuFolders(), target)) return 'overlapsOsu';
    if (await overlapsAny([target], this.#options.cacheDir)) return 'overlapsCache';
    let entries: string[] | null = null;
    try {
      const info = await stat(target);
      if (!info.isDirectory()) return 'notFolder';
      entries = await readdir(target);
    } catch {
      // Not there yet: it is created.
    }
    if (entries !== null && entries.length > 0) return 'notEmpty';
    if (!(await isWritable(target))) return 'notWritable';
    if (freeBytes !== null && freeBytes < bytes) return 'noSpace';
    return null;
  }

  async #moveTo(target: string): Promise<LibraryLocation> {
    if (this.#moving) {
      throw new OrdError('LIBRARY_MOVING', 'The library is being moved already.');
    }
    if (this.#options.fixed) throw problemError('fixed');
    this.#moving = true;
    try {
      return await this.#options.library.exclusively(async () => {
        const check = await this.checkMove(target);
        if (check.problem !== null) throw problemError(check.problem);
        await this.#transfer(this.path, check.target);
        return this.location();
      });
    } finally {
      this.#moving = false;
    }
  }

  /** Copies, checks and switches to `to`, then removes the old files (see the module comment). */
  async #transfer(from: string, to: string): Promise<void> {
    const { beforeStep, onProgress, settingsFile } = this.#options;
    const tree = await readTree(from);
    const total = tree.files.length;
    const previousSetting = await readLibrarySetting(settingsFile);
    /** The first folder the move created (the target or one of its parents), to remove on failure. */
    let created: string | undefined;
    try {
      created = await mkdir(to, { recursive: true });
      for (const dir of tree.dirs) await mkdir(path.join(to, dir), { recursive: true });

      const copying = new PhaseReporter('copy', total, tree.bytes, onProgress);
      for (const file of tree.files) {
        await beforeStep?.('copy', file.path);
        await copyFile(
          path.join(from, file.path),
          path.join(to, file.path),
          constants.COPYFILE_EXCL,
        );
        copying.step(file.size);
      }
      copying.end();

      const verifying = new PhaseReporter('verify', total, tree.bytes, onProgress);
      for (const file of tree.files) {
        await beforeStep?.('verify', file.path);
        const [source, copy] = [path.join(from, file.path), path.join(to, file.path)];
        const same =
          (await stat(copy)).size === file.size &&
          (await sha256Of(source)) === (await sha256Of(copy));
        if (!same) throw new Error(`The copy of ${file.path} differs from the original.`);
        verifying.step(file.size);
      }
      verifying.end();
    } catch (error) {
      await this.#removeCopy(to, created);
      throw moveError(error);
    }

    const isDefault = await this.#same(to, this.#options.defaultDir);
    const nextSetting = isDefault ? null : to;
    /** The old folder's name aside; null while (or when) it is still at `from`. */
    let aside: string | null = null;
    try {
      await beforeStep?.('switch');
      aside = await this.#setAside(from);
      await beforeStep?.('settings');
      await writeLibrarySetting(settingsFile, nextSetting);
      await beforeStep?.('reopen');
      this.#options.onSwitch(await this.#options.library.relocate(to));
    } catch (error) {
      if (await this.#rollBack(from, aside, previousSetting)) {
        await this.#removeCopy(to, created);
        throw moveError(error);
      }
      // The old folder is not back in place, or the setting does not name it: the verified copy
      // is the one complete library, so the move is completed instead.
      await this.#finishForward(to, nextSetting, error);
      const old = aside !== null && (await isFolder(aside)) ? aside : from;
      await this.#removeOld(old, tree);
      return;
    }
    await this.#removeOld(aside ?? from, tree);
  }

  /**
   * Undoes a switch that failed: renames the old folder back and restores the setting. True only
   * when the old folder is confirmed at `from` and the setting is as it was; a step that fails
   * is logged (the move's own error is the one reported).
   */
  async #rollBack(
    from: string,
    aside: string | null,
    previousSetting: string | null,
  ): Promise<boolean> {
    const { beforeStep, settingsFile, warn } = this.#options;
    if (aside !== null) {
      try {
        await retryWhileLocked(
          async () => {
            await beforeStep?.('restore');
            await rename(aside, from);
          },
          { delaysMs: RENAME_RETRY_DELAYS_MS },
        );
      } catch (error) {
        warn('The old library folder could not be renamed back.', error);
      }
    }
    try {
      await beforeStep?.('revert');
      await writeLibrarySetting(settingsFile, previousSetting);
    } catch (error) {
      warn('The library setting could not be restored.', error);
    }
    return (await isFolder(from)) && (await readLibrarySetting(settingsFile)) === previousSetting;
  }

  /**
   * Completes a move whose switch failed and could not be undone: the setting names the copy
   * and the library opens it. When even that fails, nothing is removed and the move's own
   * error is reported.
   */
  async #finishForward(to: string, nextSetting: string | null, cause: unknown): Promise<void> {
    const { library, onSwitch, settingsFile, warn } = this.#options;
    try {
      await writeLibrarySetting(settingsFile, nextSetting);
      onSwitch(await library.relocate(to));
    } catch (error) {
      warn(`The library move could not be completed either; its copy stays in ${to}.`, error);
      throw moveError(cause);
    }
    warn(
      'A step of the library move failed and could not be undone; the move was completed.',
      cause,
    );
  }

  /**
   * Renames the old folder aside, so that nothing uses it any more: on Windows this fails while
   * any file in it is open, which ends the move before anything changed (IN_USE). Null when the
   * folder cannot be renamed for another reason (its parent is read-only, say): its files are
   * then removed where they are.
   */
  async #setAside(from: string): Promise<string | null> {
    const aside = `${from}.ord-moved-${randomUUID().slice(0, 8)}`;
    try {
      await retryWhileLocked(() => rename(from, aside), { delaysMs: RENAME_RETRY_DELAYS_MS });
      return aside;
    } catch (error) {
      if (isLockError(error)) throw error;
      this.#options.warn(
        'The old library folder could not be renamed; it is emptied instead.',
        error,
      );
      return null;
    }
  }

  /** Removes what a failed move copied: the target was empty or did not exist. */
  async #removeCopy(to: string, created: string | undefined): Promise<void> {
    try {
      if (created !== undefined) {
        await rm(created, { recursive: true, force: true });
        return;
      }
      for (const name of await readdir(to)) {
        await rm(path.join(to, name), { recursive: true, force: true });
      }
    } catch (error) {
      this.#options.warn('The copy of a failed library move could not be removed.', error);
    }
  }

  /**
   * Removes the old library's files (the folder renamed aside, or the old folder itself), then
   * its folders. A file that cannot be removed is left there and logged: the library has moved.
   */
  async #removeOld(folder: string, tree: Tree): Promise<void> {
    const { beforeStep, onProgress, warn } = this.#options;
    const removing = new PhaseReporter('remove', tree.files.length, tree.bytes, onProgress);
    let left = 0;
    for (const file of tree.files) {
      try {
        await beforeStep?.('remove', file.path);
        await unlink(path.join(folder, file.path));
      } catch (error) {
        if (left++ === 0) warn('Some files of the old library folder could not be removed.', error);
      }
      removing.step(file.size);
    }
    removing.end();
    // Children before their parents; a folder that is not empty stays.
    for (const dir of [...tree.dirs].reverse()) {
      await rmdir(path.join(folder, dir)).catch(() => {});
    }
    await rmdir(folder).catch(() => {});
  }
}

/**
 * `target` as the library would use it: absolute and normalised. A relative path, or on
 * Windows a device path (`\\?\`, `\\.\`), is a bad request.
 */
function normaliseTarget(target: string): string {
  if (!path.isAbsolute(target) || /^[\\/]{2}[?.][\\/]/.test(target)) {
    throw new OrdError('BAD_REQUEST', 'The folder must be an absolute path.');
  }
  return path.resolve(target);
}
