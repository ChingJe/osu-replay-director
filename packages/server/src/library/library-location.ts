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

import { randomUUID } from 'node:crypto';
import {
  constants,
  copyFile,
  mkdir,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
} from 'node:fs/promises';
import path from 'node:path';
import type {
  LibraryLocation,
  LibraryProblem,
  MoveCheck,
  MoveProblem,
  MoveProgress,
  UseCheck,
} from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { freeSpace, spaceMargin } from '../fs/free-space.ts';
import { hashFile } from '../fs/file-hash.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { isLockError, retryWhileLocked } from '../fs/file-locks.ts';
import { folderContains } from '../inside.ts';
import {
  caseInsensitiveAt,
  overlapsAny,
  realPathOf,
  sameFolder,
} from '../installs/folder-overlap.ts';
import { isFolder } from '../fs/is-folder.ts';
import type { LibraryService } from './library.ts';
import {
  asideName,
  isEmptySkeleton,
  RENAME_RETRY_DELAYS_MS,
  readChoice,
  readLibrarySetting,
  readLibrarySettings,
  resolveLibraryDir,
  writeLibrarySetting,
} from './library-setting.ts';
import type { LibrarySetting } from './library-setting.ts';
import { LibraryProblems, stillError } from './library-problem.ts';
import type { LibraryProblemsOptions } from './library-problem.ts';
import { USE_PROBLEM_MESSAGES, checkUse } from './library-use.ts';
import { isWritable, osuInTree, readTree, underFile } from './move-fs.ts';
import type { Tree } from './move-fs.ts';
import { PhaseReporter } from './move-progress.ts';

/**
 * The folder made for the library inside a folder the user picks that already holds other
 * things, so that the library does not mix its files with them.
 */
export const LIBRARY_SUBFOLDER = 'osu-replay-director';

/** The error a move fails with when `library.checkMove` reports `problem`. */
function problemError(problem: MoveProblem, place: string | null = null): OrdError {
  switch (problem) {
    case 'holdsOsu':
      return new OrdError(
        'WRITE_FAILED',
        `${place} is an osu! folder inside the library folder, so nothing was moved. Move osu! out of it first.`,
      );
    case 'linkedFolder':
      return new OrdError(
        'WRITE_FAILED',
        `${place} is a link to another folder, whose files would not be moved, so nothing was moved. Replace the link with the folder itself, then try again.`,
      );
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

/**
 * What a failure of a move step means for the user. `unfinished` is for a move that went too
 * far to be undone: it says what state that leaves instead of "nothing was moved".
 */
function moveError(error: unknown, unfinished?: string): unknown {
  if (error instanceof OrdError) return error;
  if (isLockError(error)) {
    return new OrdError(
      'IN_USE',
      unfinished === undefined
        ? 'A file of the library is in use, so nothing was moved. Close what uses it and try again.'
        : `A file of the library is in use, so ${unfinished}.`,
      error,
    );
  }
  return filesystemFailure(error, unfinished ?? 'nothing was moved', 'both') ?? error;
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
  /** Whether a folder overlaps an osu! folder, which the library must keep clear of (`OsuFolders`). */
  overlapsOsu(folder: string): Promise<boolean>;
  /** The osu! folder in a folder (`OsuFolders.foundIn`), beside those its files tell of. */
  osuFolderIn?(folder: string): Promise<string | null>;
  /** See `LibraryProblemsOptions`. */
  libraryInOsu?: LibraryProblemsOptions['libraryInOsu'];
  onProblem?: LibraryProblemsOptions['onProblem'];
  /**
   * The library opened the new folder `paths`: `move` when it is the same library in another
   * place (all its files went with it), `use` when it is another library that already was there.
   */
  onSwitch(paths: DataPaths, kind: 'move' | 'use'): void;
  onProgress(progress: MoveProgress): void;
  /** Stops the background work that reads the library's files; resolves to what resumes it. */
  pauseBackground?(): Promise<() => void>;
  warn: (message: string, error?: unknown) => void;
  /** Whether files are being imported into the library: it neither moves nor switches meanwhile (IMPORT_RUNNING). */
  importRunning?: () => boolean;
  /** Whether an export runs or waits to start: its files are the library's, so the same holds (EXPORT_RUNNING). */
  exportsUnfinished?: () => boolean;
  /** Whether an export runs or is being queued: the chosen library is not opened meanwhile (EXPORT_RUNNING). */
  exportsBusy?: () => boolean;
  /** A move or switch of the library has ended, done or not: what waited for it can go on. */
  onSettled?(): void;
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
  readonly #problems: LibraryProblems;
  #moving = false;
  /** {@link removeLeftover} at work (a move waits for it). */
  #cleaning: Promise<void> = Promise.resolve();

  constructor(options: LibraryLocationOptions) {
    this.#options = options;
    this.#problems = new LibraryProblems(
      options,
      () => this.path,
      () => this.#moving,
    );
  }

  /** The library folder in use. */
  get path(): string {
    return this.#options.library.dataDir();
  }

  /** A move is running (the channels that change or list the library refuse meanwhile). */
  get moving(): boolean {
    return this.#moving;
  }

  /**
   * IMPORT_RUNNING while files are being imported (they are written into the folder that would
   * change), EXPORT_RUNNING while `exporting` says so (an export reads that folder).
   */
  #refuseWhileInUse(exporting: (() => boolean) | undefined): void {
    if (this.#options.importRunning?.() === true) {
      throw new OrdError(
        'IMPORT_RUNNING',
        'Files are being imported. Wait until they are done, or cancel them, then try again.',
      );
    }
    if (exporting?.() === true) {
      throw new OrdError(
        'EXPORT_RUNNING',
        'Videos are being exported or are waiting to be. Wait until they are done, or cancel them, then try again.',
      );
    }
  }

  async location(): Promise<LibraryLocation> {
    return this.#location(await this.problem());
  }

  async #location(problem: LibraryProblem | null): Promise<LibraryLocation> {
    const { defaultDir, fixed } = this.#options;
    const current = this.path;
    const tree = await readTree(current);
    return {
      path: current,
      defaultPath: defaultDir,
      isDefault: await sameFolder(current, defaultDir),
      fixed,
      files: tree.files.length,
      bytes: tree.bytes,
      problem,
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
    const osu = await this.#osuInLibrary(tree);
    const problem = await this.#problemOf(resolved, tree, osu, freeBytes);
    return {
      target: resolved,
      problem,
      place:
        problem === 'linkedFolder'
          ? path.join(this.path, tree.links[0]!)
          : problem === 'holdsOsu'
            ? osu
            : null,
      files: tree.files.length,
      bytes: tree.bytes,
      freeBytes,
    };
  }

  /** The osu! folder that the library folder, whose files are `tree`, holds; null without one. */
  async #osuInLibrary(tree: Tree): Promise<string | null> {
    if (this.#options.fixed) return null;
    const seen = osuInTree(tree);
    if (seen !== null) return path.join(this.path, seen);
    return (await this.#options.osuFolderIn?.(this.path)) ?? null;
  }

  /**
   * The library folder to use when the user picks `chosen`: `chosen` itself when it is new or
   * empty (or is a file or the library folder, which the checks then refuse), else the
   * {@link LIBRARY_SUBFOLDER} inside it.
   */
  async #destinationIn(chosen: string): Promise<string> {
    if (await sameFolder(chosen, this.path).catch(() => false)) return chosen;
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
      ((await sameFolder(target, this.#options.defaultDir)) && (await isEmptySkeleton(target)))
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
    const { defaultDir, fixed, settingsFile } = this.#options;
    if (fixed || !(await sameFolder(this.path, defaultDir))) return this.#moveTo(defaultDir);
    const problem = await this.problem();
    if (problem === null || problem.kind === 'insideOsu') return this.location();
    // The default library is open already: only the choice that could not be followed goes, which
    // no export is in the way of.
    return this.#change(
      async () => {
        const { movedFrom } = await readLibrarySettings(settingsFile);
        await writeLibrarySetting(settingsFile, { dir: null, movedFrom });
      },
      () => false,
    );
  }

  /** The first problem of moving the library to `target` (see `MoveProblem` for the order). */
  async #problemOf(
    target: string,
    tree: Tree,
    osuInLibrary: string | null,
    freeBytes: number | null,
  ): Promise<MoveProblem | null> {
    if (this.#options.fixed) return 'fixed';
    if (tree.links.length > 0) return 'linkedFolder';
    if (osuInLibrary !== null) return 'holdsOsu';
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
    if (await this.#options.overlapsOsu(target)) return 'overlapsOsu';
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
    if (freeBytes !== null && freeBytes < tree.bytes + spaceMargin(tree.bytes)) return 'noSpace';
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
      overlapsOsu: async (folder) =>
        (await this.#options.overlapsOsu(folder)) && !(await this.#mayReturnTo(target)),
    });

  /**
   * Whether `target` may be the library that the settings, damaged now, named: one that an earlier
   * version let be chosen inside an osu! folder would open, so it is not refused for that.
   */
  async #mayReturnTo(target: string): Promise<boolean> {
    const choice = await readChoice(this.#options.settingsFile);
    if ('dir' in choice || choice.problem.kind !== 'damaged') return false;
    return (await this.#options.libraryInOsu?.(target))?.kind === 'inside';
  }

  /**
   * See `library.use`: `target` is the folder `library.checkUse` answered with. Nothing is
   * copied, moved or deleted: the setting names the folder and the library opens it.
   */
  async use(target: string): Promise<LibraryLocation> {
    return this.#useFolder(normaliseTarget(target));
  }

  #useFolder(target: string): Promise<LibraryLocation> {
    return this.#change(async () => {
      await this.#refuseWithLeftover();
      const check = await this.#checkUse(target);
      if (check.problem !== null) {
        throw new OrdError('BAD_REQUEST', USE_PROBLEM_MESSAGES[check.problem]);
      }
      const { settingsFile } = this.#options;
      const previous = await readLibrarySettings(settingsFile);
      const isDefault = await sameFolder(check.target, this.#options.defaultDir);
      // The default folder under another spelling is used under its own, as a move does.
      const dir = isDefault ? null : check.target;
      await writeLibrarySetting(settingsFile, { dir, movedFrom: previous.movedFrom });
      try {
        this.#options.onSwitch(await this.#options.library.relocate(check.target), 'use');
      } catch (error) {
        // The library stays where it was, and so does the setting.
        await writeLibrarySetting(settingsFile, previous).catch((restoreError: unknown) =>
          this.#options.warn('The library setting could not be restored.', restoreError),
        );
        throw error;
      }
    });
  }

  /** See `library.problem`. */
  async problem(again = false): Promise<LibraryProblem | null> {
    if (again && !this.#moving) await this.osuFoldersChanged();
    // While the library moves, the settings name the new folder before it is opened.
    return this.#moving ? null : this.#problems.current();
  }

  /** The folders of osu! are others than before: the open library is looked at again. */
  osuFoldersChanged(): Promise<void> {
    return this.#problems.osuChanged();
  }

  /** See `LibraryProblems.refuseWrites`. */
  refuseWrites(places: readonly (keyof DataPaths)[]): Promise<void> {
    return this.#problems.refuseWrites(places);
  }

  /** Whether {@link refuseWrites} lets `place` be written. */
  writable(place: keyof DataPaths): Promise<boolean> {
    return this.#problems.writable(place);
  }

  /**
   * See `library.openChosen`: as the next start would, without waiting for it. As then, exports
   * that wait stay in the queue: those made before the folder went missing are of this library.
   */
  openChosen(): Promise<LibraryLocation> {
    return this.#change(async () => {
      // Throws while the settings cannot be read.
      await readLibrarySettings(this.#options.settingsFile);
      const problem = await this.#problems.lookAgain();
      if (problem === null || problem.kind === 'insideOsu') return;
      // The library open is the one chosen, as another start would have it too.
      const stays = problem.kind === 'linkedOsu' || (problem.kind === 'unknownOsu' && problem.open);
      if (stays) throw stillError(problem);
      const dir = await resolveLibraryDir(this.#options);
      if (await sameFolder(dir, this.path)) throw stillError(problem);
      this.#options.onSwitch(await this.#options.library.relocate(dir), 'use');
    }, this.#options.exportsBusy);
  }

  async #moveTo(target: string): Promise<LibraryLocation> {
    if (this.#options.fixed) throw problemError('fixed');
    return this.#change(async () => {
      await this.#refuseWithLeftover();
      const check = await this.#check(target, false);
      if (check.problem !== null) throw problemError(check.problem, check.place);
      // The default folder under another spelling (case, a link) is used under its own, which
      // the next start looks for (and finds a renamed-aside copy of) by name.
      const isDefault = await sameFolder(check.target, this.#options.defaultDir);
      await this.#transfer(this.path, isDefault ? this.#options.defaultDir : check.target);
    });
  }

  /**
   * Runs `task`, which opens the library in another folder: one at a time, with nothing else
   * changing the library or reading its files. Refused while `exporting` says that an export is in
   * the way. Resolves to where the library is then.
   */
  async #change(
    task: () => Promise<void>,
    exporting = this.#options.exportsUnfinished,
  ): Promise<LibraryLocation> {
    if (this.#moving) {
      throw new OrdError('LIBRARY_MOVING', 'The library is being moved already.');
    }
    this.#refuseWhileInUse(exporting);
    this.#moving = true;
    try {
      return await this.#options.library.exclusively(async () => {
        await this.#cleaning;
        // The star ratings and pp computed in the background read the library's files, which
        // come and go during a move: that waits until the move has ended.
        const resume = await this.#options.pauseBackground?.();
        try {
          await task();
          return await this.#location(await this.#problems.lookAgain());
        } finally {
          resume?.();
        }
      });
    } catch (error) {
      this.#moving = false;
      // The page still shows what was wrong before; a change of osu! meanwhile was not looked at.
      void this.osuFoldersChanged().catch((failure: unknown) =>
        this.#options.warn('The library could not be compared with the osu! folders.', failure),
      );
      throw error;
    } finally {
      this.#moving = false;
      this.#options.onSettled?.();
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
          (await hashFile(source)).sha256 === (await hashFile(copy)).sha256;
        if (!same) throw new Error(`The copy of ${file.path} differs from the original.`);
        verifying.step(file.size);
      }
      verifying.end();
    } catch (error) {
      await this.#removeCopy(to, created);
      throw moveError(error);
    }

    const isDefault = await sameFolder(to, this.#options.defaultDir);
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
      this.#options.onSwitch(await this.#options.library.relocate(to), 'move');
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
    // A setting that cannot be read may name the copy: only one that was read says it does not.
    const restored = await readLibrarySetting(settingsFile).then(
      (dir) => dir === previousSetting.dir,
      () => false,
    );
    return restored && (await isFolder(from));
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
      onSwitch(await library.relocate(to), 'move');
    } catch (error) {
      warn(`The library move could not be completed either; its copy stays in ${to}.`, error);
      // The library's folder is gone (set aside): nothing may change it, or create it anew,
      // until the next start opens the folder the setting names.
      library.halt();
      throw moveError(
        cause,
        `the move was not finished (a complete copy of the library is in ${to}; restart the application)`,
      );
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
      if (!(await sameFolder(this.path, setting.dir ?? defaultDir))) return;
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
