/**
 * Where the library folder is (the imported beatmap sets, skins and replays), and moving it.
 *
 * The folder the user chose is kept in the settings (see `library-setting.ts`). `ORD_DATA_DIR`
 * fixes the folder instead (tests, portable setups): it cannot be moved then.
 *
 * A move copies every file to the new folder and checks each copy (size and SHA-256). Until
 * then, nothing else has changed: a failure removes the copy. Then it switches: the setting is
 * written to name the copy (and the name the old folder is about to get), the old folder is
 * renamed aside (which on Windows fails while a file in it stays open) and the library opens the
 * copy. Only then are the old files removed.
 *
 * What is guaranteed:
 * - The folder the setting names always holds a complete library, so if the application ends
 *   at any point it opens a complete one. The next start renames an old folder that is still
 *   aside back when the setting names it (a failure was being undone), or removes it when the
 *   setting names the copy.
 * - A failed switch is undone (the old folder renamed back, the setting restored) and only then
 *   is the copy removed. When it cannot be undone, the move is completed on the copy instead
 *   and a warning is logged; when even that fails, nothing is removed.
 * - An incomplete copy left when the application ends while copying is not removed: the setting
 *   still names the old folder, and the user can delete the copy. When it ends just after the
 *   setting was written, the old folder stays as a second complete copy.
 */

import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { Dirent } from 'node:fs';
import {
  constants,
  copyFile,
  mkdir,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  statfs,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import type { LibraryLocation, MoveCheck, MoveProblem, MoveProgress, UseCheck } from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { isLockError, retryWhileLocked } from '../file-locks.ts';
import {
  caseInsensitiveAt,
  folderContains,
  overlapsAny,
  realPathOf,
} from '../installs/folder-overlap.ts';
import type { LibraryService } from './library.ts';
import {
  asideName,
  isEmptySkeleton,
  isFolder,
  RENAME_RETRY_DELAYS_MS,
  readLibrarySetting,
  readLibrarySettings,
  writeLibrarySetting,
} from './library-setting.ts';
import type { LibrarySetting } from './library-setting.ts';
import { USE_PROBLEM_MESSAGES, checkUse } from './library-use.ts';

/**
 * The free space a move leaves on the target's drive, beyond the library's size: 5% of it, at
 * least 100 MB. The drive is shared (with the settings, the cache and other programs), and the
 * file system needs room of its own for the folders and files written.
 */
export function spaceMargin(bytes: number): number {
  return Math.max(Math.ceil(bytes * 0.05), 100 * 1024 * 1024);
}

/** At most one progress report per this many milliseconds (and one at the end of each phase). */
const PROGRESS_INTERVAL_MS = 100;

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

/**
 * Whether a file stands where one of the folders above `target` should be. POSIX systems
 * report such a path as ENOTDIR; Windows reports it as missing (ENOENT), as if the folders
 * could still be created.
 */
async function underFile(target: string): Promise<boolean> {
  let current = path.resolve(target);
  for (;;) {
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
    const info = await stat(current).catch(() => null);
    if (info !== null) return !info.isDirectory();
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

/**
 * The folder made for the library inside a folder the user picks that already holds other
 * things, so that the library does not mix its files with them.
 */
export const LIBRARY_SUBFOLDER = 'osu-replay-director';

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
  | 'revert'
  /** Completing a switch that could not be undone. */
  | 'forward';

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
  /** Stops the background work that reads the library's files; resolves to what resumes it. */
  pauseBackground?(): Promise<() => void>;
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
  /** {@link removeLeftover} at work (a move waits for it). */
  #cleaning: Promise<void> = Promise.resolve();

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

  /**
   * See `library.checkMove`: the folder chosen, or the {@link LIBRARY_SUBFOLDER} inside it when
   * it already holds other things.
   */
  async checkMove(target: string): Promise<MoveCheck> {
    return this.#check(normaliseTarget(target), true);
  }

  /** `library.checkMove` of `resolved`, used as it is unless `pick` lets it pick a subfolder. */
  async #check(resolved: string, pick: boolean): Promise<MoveCheck> {
    if (pick) resolved = await this.#destinationIn(resolved);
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

  /**
   * The library folder to use when the user picks `chosen`: `chosen` itself when it is new or
   * empty (or is a file or the library folder, which the checks then refuse), else the
   * {@link LIBRARY_SUBFOLDER} inside it.
   */
  async #destinationIn(chosen: string): Promise<string> {
    if (await this.#same(chosen, this.path).catch(() => false)) return chosen;
    if (await this.#isEmptyTarget(chosen)) return chosen;
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(chosen);
    } catch {
      return chosen;
    }
    return info.isDirectory() ? path.join(chosen, LIBRARY_SUBFOLDER) : chosen;
  }

  /**
   * Whether `target` holds nothing (or is not there yet). The default folder may hold the empty
   * folders a library makes when it opens (it was opened there for a run while the chosen
   * folder was missing): that is as good as empty.
   */
  async #isEmptyTarget(target: string): Promise<boolean> {
    let entries: string[];
    try {
      entries = await readdir(target);
    } catch {
      return true;
    }
    return (
      entries.length === 0 ||
      ((await this.#same(target, this.#options.defaultDir)) && (await isEmptySkeleton(target)))
    );
  }

  /**
   * See `library.move`: `target` is the folder `library.checkMove` answered with. It is used as
   * it is: a folder that has been filled since is refused, not swapped for a subfolder the user
   * did not see.
   */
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
    let realTarget: string;
    try {
      realTarget = await realPathOf(target);
    } catch (error) {
      // A file where a folder of the path should be, or a folder that cannot be looked into.
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOTDIR' || code === 'ELOOP') return 'notFolder';
      if (code === 'EACCES' || code === 'EPERM') return 'notWritable';
      throw error;
    }
    if (await underFile(target)) return 'notFolder';
    const realLibrary = await realPathOf(this.path);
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
    if (entries !== null && !(await this.#isEmptyTarget(target))) return 'notEmpty';
    if (!(await isWritable(target))) return 'notWritable';
    if (freeBytes !== null && freeBytes < bytes + spaceMargin(bytes)) return 'noSpace';
    return null;
  }

  /** See `library.checkUse`. */
  async checkUse(target: string): Promise<UseCheck> {
    return this.#checkUse(normaliseTarget(target));
  }

  #checkUse = (target: string): Promise<UseCheck> =>
    checkUse(target, {
      ...this.#options,
      libraryPath: this.path,
      same: (a, b) => this.#same(a, b),
    });

  /**
   * See `library.use`: `target` is the folder `library.checkUse` answered with. Nothing is
   * copied, moved or deleted: the setting names the folder and the library opens it.
   */
  async use(target: string): Promise<LibraryLocation> {
    return this.#useFolder(normaliseTarget(target));
  }

  async #useFolder(target: string): Promise<LibraryLocation> {
    if (this.#moving) {
      throw new OrdError('LIBRARY_MOVING', 'The library is being moved already.');
    }
    this.#moving = true;
    try {
      return await this.#options.library.exclusively(async () => {
        await this.#cleaning;
        await this.#refuseWithLeftover();
        const resume = await this.#options.pauseBackground?.();
        try {
          const check = await this.#checkUse(target);
          if (check.problem !== null) {
            throw new OrdError('BAD_REQUEST', USE_PROBLEM_MESSAGES[check.problem]);
          }
          const { settingsFile } = this.#options;
          const previous = await readLibrarySettings(settingsFile);
          const isDefault = await this.#same(check.target, this.#options.defaultDir);
          // The default folder under another spelling is used under its own, as a move does.
          const dir = isDefault ? null : check.target;
          await writeLibrarySetting(settingsFile, { dir, movedFrom: previous.movedFrom });
          try {
            this.#options.onSwitch(await this.#options.library.relocate(check.target));
          } catch (error) {
            // The library stays where it was, and so does the setting.
            await writeLibrarySetting(settingsFile, previous).catch((restoreError: unknown) =>
              this.#options.warn('The library setting could not be restored.', restoreError),
            );
            throw error;
          }
          return await this.location();
        } finally {
          resume?.();
        }
      });
    } finally {
      this.#moving = false;
    }
  }

  async #moveTo(target: string): Promise<LibraryLocation> {
    if (this.#moving) {
      throw new OrdError('LIBRARY_MOVING', 'The library is being moved already.');
    }
    if (this.#options.fixed) throw problemError('fixed');
    this.#moving = true;
    try {
      return await this.#options.library.exclusively(async () => {
        await this.#cleaning;
        await this.#refuseWithLeftover();
        // The star ratings and pp computed in the background read the library's files, which
        // come and go during a move: that waits until the move has ended.
        const resume = await this.#options.pauseBackground?.();
        try {
          const check = await this.#check(target, false);
          if (check.problem !== null) throw problemError(check.problem);
          // The default folder under another spelling (case, a link) is used under its own, which
          // the next start looks for (and finds a renamed-aside copy of) by name.
          const isDefault = await this.#same(check.target, this.#options.defaultDir);
          await this.#transfer(this.path, isDefault ? this.#options.defaultDir : check.target);
          return await this.location();
        } finally {
          resume?.();
        }
      });
    } finally {
      this.#moving = false;
    }
  }

  /**
   * Refuses a move while the old folder of an earlier one is still there (its files could not
   * all be removed): the setting names one such folder at a time, and a new move would forget it.
   */
  async #refuseWithLeftover(): Promise<void> {
    const { movedFrom } = await readLibrarySettings(this.#options.settingsFile);
    if (movedFrom === null || !(await isFolder(movedFrom))) return;
    this.#options.warn(`The old folder of an earlier library move is still there: ${movedFrom}`);
    throw new OrdError(
      'OLD_LIBRARY_LEFT',
      `The old folder of an earlier move is still there (${movedFrom}).`,
    );
  }

  /** Copies, checks and switches to `to`, then removes the old files (see the module comment). */
  async #transfer(from: string, to: string): Promise<void> {
    const { beforeStep, onProgress, settingsFile } = this.#options;
    const tree = await readTree(from);
    const total = tree.files.length;
    const previousSetting = await readLibrarySettings(settingsFile);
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
    const aside = asideName(from, randomUUID().slice(0, 8));
    const next: LibrarySetting = { dir: isDefault ? null : to, movedFrom: aside };
    /** Whether the old folder was renamed to `aside`. */
    let renamed = false;
    try {
      // The setting names the verified copy before the old folder goes away: if the application
      // ends from here on, it opens a complete library (and removes the old folder at start).
      await beforeStep?.('settings');
      await writeLibrarySetting(settingsFile, next);
      await beforeStep?.('switch');
      renamed = await this.#setAside(from, aside);
      await beforeStep?.('reopen');
      this.#options.onSwitch(await this.#options.library.relocate(to));
    } catch (error) {
      if (await this.#rollBack(from, renamed ? aside : null, previousSetting)) {
        await this.#removeCopy(to, created);
        throw moveError(error);
      }
      // The old folder is not back in place, or the setting does not name it: the verified copy
      // is the one complete library, so the move is completed instead.
      await this.#finishForward(to, next, error);
      await this.#removeOld(renamed && (await isFolder(aside)) ? aside : from, tree, next);
      return;
    }
    await this.#removeOld(renamed ? aside : from, tree, next);
  }

  /**
   * Undoes a switch that failed: renames the old folder back and restores the setting. True only
   * when the old folder is confirmed at `from` and the setting is as it was; a step that fails
   * is logged (the move's own error is the one reported). When the folder cannot be renamed
   * back, the setting is left naming the copy.
   */
  async #rollBack(
    from: string,
    aside: string | null,
    previousSetting: LibrarySetting,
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
        // The setting keeps naming the complete copy, which the move then completes onto.
        warn('The old library folder could not be renamed back.', error);
        return false;
      }
    }
    try {
      await beforeStep?.('revert');
      await writeLibrarySetting(settingsFile, previousSetting);
    } catch (error) {
      warn('The library setting could not be restored.', error);
    }
    return (
      (await isFolder(from)) && (await readLibrarySetting(settingsFile)) === previousSetting.dir
    );
  }

  /**
   * Completes a move whose switch failed and could not be undone: the setting names the copy
   * and the library opens it. When even that fails, nothing is removed and the move's own
   * error is reported.
   */
  async #finishForward(to: string, next: LibrarySetting, cause: unknown): Promise<void> {
    const { beforeStep, library, onSwitch, settingsFile, warn } = this.#options;
    try {
      await beforeStep?.('forward');
      await writeLibrarySetting(settingsFile, next);
      onSwitch(await library.relocate(to));
    } catch (error) {
      warn(`The library move could not be completed either; its copy stays in ${to}.`, error);
      // The library's folder is gone (set aside): nothing may change it, or create it anew,
      // until the next start opens the folder the setting names.
      library.halt();
      throw moveError(cause);
    }
    warn(
      'A step of the library move failed and could not be undone; the move was completed.',
      cause,
    );
  }

  /**
   * Renames the old folder to `aside`, so that nothing uses it any more: on Windows this fails
   * while any file in it stays open, which ends the move before anything changed (IN_USE). False
   * when the folder cannot be renamed for another reason (its parent is read-only, say): its
   * files are then removed where they are.
   */
  async #setAside(from: string, aside: string): Promise<boolean> {
    try {
      await retryWhileLocked(() => rename(from, aside), { delaysMs: RENAME_RETRY_DELAYS_MS });
      return true;
    } catch (error) {
      if (isLockError(error)) throw error;
      this.#options.warn(
        'The old library folder could not be renamed; it is emptied instead.',
        error,
      );
      return false;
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
  async #removeOld(folder: string, tree: Tree, next: LibrarySetting): Promise<void> {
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
    // The setting stops naming the old folder once it is gone (otherwise the next start retries).
    if (next.movedFrom !== null && !(await isFolder(next.movedFrom))) {
      await writeLibrarySetting(this.#options.settingsFile, {
        dir: next.dir,
        movedFrom: null,
      }).catch((error: unknown) => warn('The library setting could not be saved.', error));
    }
  }

  /**
   * Removes the old folder a move renamed aside and could not remove before the application
   * ended. Only while the library is open in the folder the setting names (whose copy was
   * verified before the setting named it); never fails, problems are logged.
   */
  removeLeftover(): Promise<void> {
    this.#cleaning = this.#removeLeftover();
    return this.#cleaning;
  }

  async #removeLeftover(): Promise<void> {
    const { defaultDir, settingsFile, warn } = this.#options;
    try {
      const setting = await readLibrarySettings(settingsFile);
      if (setting.movedFrom === null || this.#moving) return;
      if (!(await this.#same(this.path, setting.dir ?? defaultDir))) return;
      if (await isFolder(setting.movedFrom)) {
        warn(`Removing ${setting.movedFrom}, the old folder of an unfinished library move.`);
        await rm(setting.movedFrom, { recursive: true, force: true });
      }
      await writeLibrarySetting(settingsFile, { dir: setting.dir, movedFrom: null });
    } catch (error) {
      warn('The old folder of an unfinished library move could not be removed.', error);
    }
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
