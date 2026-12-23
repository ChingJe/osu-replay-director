/**
 * Where the library folder is (the imported beatmap sets, skins and replays), and moving it.
 *
 * The folder the user chose is kept in the settings (see `library-setting.ts`). `ORD_DATA_DIR`
 * fixes the folder instead (tests, portable setups): it cannot be moved then.
 *
 * A move copies every file of the application's own (`own-names.ts`) to the new folder and checks
 * each copy (SHA-256). Until then, nothing else has changed: a failure removes the copy. Then it
 * switches: the setting is written to name the copy (and the name the old folder is about to
 * get), the old folder is renamed aside (which on Windows fails while a file in it stays open)
 * and the library opens the copy. Only then are the old files removed (`old-library.ts`). An old
 * folder that holds other things keeps its name throughout: osu! may be one of them.
 *
 * What is guaranteed:
 * - The folder the setting names always holds a complete library, so if the application ends
 *   at any point it opens a complete one. The next start renames an old folder that is still
 *   aside back when the setting names it (a failure was being undone), or goes on removing the
 *   old files when the setting names the copy.
 * - A failed switch is undone (the old folder renamed back, the setting restored) and only then
 *   is the copy removed. When it cannot be undone, the move is completed on the copy instead
 *   and a warning is logged; when even that fails, nothing is removed.
 * - An incomplete copy left when the application ends while copying is not removed: the setting
 *   still names the old folder, and the user can delete the copy.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import type {
  LeftBehind,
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
import { flushFile, flushFolder } from '../fs/flush-file.ts';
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
  withoutMove,
  writeLibrarySetting,
} from './library-setting.ts';
import type { LibrarySetting } from './library-setting.ts';
import { CopyMade } from './copy-made.ts';
import { printPair, sameContents } from './file-print.ts';
import type { PairPrint } from './file-print.ts';
import { MOVE_RECORD_FILE } from './move-record.ts';
import { OldLibrary } from './old-library.ts';
import { placeAt, placeRenamed } from './remove-twin.ts';
import type { Place } from './remove-twin.ts';
import { problemError } from './move-problem.ts';
import { LibraryProblems, stillError } from './library-problem.ts';
import type { LibraryProblemsOptions } from './library-problem.ts';
import { USE_PROBLEM_MESSAGES, checkUse } from './library-use.ts';
import { closedText, enterLibrary, resolveLibraryDir } from './library-entry.ts';
import type { EntryOptions } from './library-entry.ts';
import type { OsuWithin } from '../installs/known-songs.ts';
import { libraryPlaces } from '../installs/library-places.ts';
import { isWritable, mayHoldSongs, osuInTree, ownNameIn, readTree, underFile } from './move-fs.ts';
import type { Tree } from './move-fs.ts';
import { PhaseReporter } from './move-progress.ts';

/**
 * The folder made for the library inside a folder the user picks that already holds other
 * things, so that the library does not mix its files with them.
 */
export const LIBRARY_SUBFOLDER = 'osu-replay-director';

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

/**
 * What a target is: a folder the user picked, the one a check answered with, or the default folder
 * that the user asked to go back to, which may hold other things than the application's.
 */
type Target = 'picked' | 'checked' | 'reset';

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

export interface LibraryLocationOptions extends EntryOptions {
  /** The library, whose folder this moves. */
  library: LibraryService;
  /** The application's cache folder, which the library must keep clear of. */
  cacheDir: string;
  overlapsOsu(folder: string): Promise<boolean>;
  /** The Songs folder found before that holds `folder`. */
  knownSongsAt?(folder: string): Promise<string | null>;
  /** `mayHoldSongs`: whether a folder below the application's own can be a Songs folder. */
  osuFolderIn?(folder: string, mayHoldSongs: boolean): Promise<OsuWithin | null>;
  mustChooseOsu?(): Promise<boolean>;
  onProblem?: LibraryProblemsOptions['onProblem'];
  /**
   * The library opened the new folder `paths`: `move` when it is the same library in another
   * place (all its files went with it), `use` when it is another library that already was there.
   */
  onSwitch(paths: DataPaths, kind: 'move' | 'use'): void;
  onProgress(progress: MoveProgress): void;
  /** Stops the background work that reads the library's files; resolves to what resumes it. */
  pauseBackground?(): Promise<() => void>;
  /** Whether files are being imported into the library: it neither moves nor switches meanwhile (IMPORT_RUNNING). */
  importRunning?: () => boolean;
  exportsUnfinished?: () => boolean;
  exportsBusy?: () => boolean;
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
  readonly #old: OldLibrary;
  /** {@link removeLeftover} at work (a move waits for it). */
  #cleaning: Promise<void> = Promise.resolve();

  constructor(options: LibraryLocationOptions) {
    this.#options = options;
    this.#problems = new LibraryProblems(
      options,
      () => this.path,
      () => this.#moving,
    );
    const { settingsFile, defaultDir, fixed, onProgress, warn, beforeStep } = options;
    this.#old = new OldLibrary({
      settingsFile,
      defaultDir,
      fixed,
      openLibrary: () => this.path,
      writeSetting: (setting) => this.#write(setting),
      onProgress,
      beforeRemove: (file) => beforeStep?.('remove', file),
      warn,
    });
  }

  /** The library folder in use. */
  get path(): string {
    return this.#options.library.dataDir();
  }

  /** A move is running (the channels that change or list the library refuse meanwhile). */
  get moving(): boolean {
    return this.#moving;
  }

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
    return this.#check(normaliseTarget(target), 'picked');
  }

  async #check(resolved: string, kind: Target): Promise<MoveCheck> {
    if (kind === 'picked') resolved = await this.#destinationIn(resolved);
    const tree = await readTree(this.path);
    const freeBytes = await (this.#options.freeSpace ?? freeSpace)(resolved);
    const osu = await this.#osuInLibrary(tree);
    const { problem, place = null } = await this.#problemOf(resolved, kind, tree, osu, freeBytes);
    return {
      target: resolved,
      problem,
      place,
      files: tree.files.length,
      bytes: tree.bytes,
      freeBytes,
    };
  }

  async #osuInLibrary(tree: Tree): Promise<OsuWithin | null> {
    if (this.#options.fixed) return null;
    const seen = osuInTree(tree);
    if (seen !== null) return { problem: 'holdsOsu', place: path.join(this.path, seen) };
    return (await this.#options.osuFolderIn?.(this.path, mayHoldSongs(tree))) ?? null;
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
    return this.#moveTo(normaliseTarget(target), 'checked');
  }

  /** See `library.resetLocation`. */
  async resetLocation(): Promise<LibraryLocation> {
    const { defaultDir, fixed, settingsFile } = this.#options;
    if (fixed || !(await sameFolder(this.path, defaultDir))) {
      return this.#moveTo(defaultDir, 'reset');
    }
    const problem = await this.problem();
    if (problem === null || problem.kind === 'insideOsu') return this.location();
    // The default library is open already: only the choice that could not be followed goes, which
    // no export is in the way of.
    return this.#change(
      async () => {
        const setting = await readLibrarySettings(settingsFile);
        await this.#old.giveUp(setting);
        await this.#write({ ...withoutMove(setting), dir: null });
      },
      () => false,
    );
  }

  /** The first problem of moving the library to `target` (see `MoveProblem` for the order). */
  async #problemOf(
    target: string,
    kind: Target,
    tree: Tree,
    osuInLibrary: OsuWithin | null,
    freeBytes: number | null,
  ): Promise<{ problem: MoveProblem | null; place?: string }> {
    if (this.#options.fixed) return { problem: 'fixed' };
    const [link] = tree.links;
    if (link !== undefined) return { problem: 'linkedFolder', place: path.join(this.path, link) };
    if (osuInLibrary !== null) return osuInLibrary;
    let realTarget: string;
    try {
      realTarget = await realPathOf(target);
    } catch (error) {
      // A file where a folder of the path should be, or a folder that cannot be looked into.
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOTDIR' || code === 'ELOOP') return { problem: 'notFolder' };
      if (code === 'EACCES' || code === 'EPERM') return { problem: 'notWritable' };
      throw error;
    }
    if (await underFile(target)) return { problem: 'notFolder' };
    const realLibrary = await realPathOf(this.path);
    const caseInsensitive =
      (await caseInsensitiveAt(realLibrary)) || (await caseInsensitiveAt(realTarget));
    const inLibrary = folderContains(realLibrary, realTarget, caseInsensitive);
    const holdsLibrary = folderContains(realTarget, realLibrary, caseInsensitive);
    if (inLibrary && holdsLibrary) return { problem: 'same' };
    if (inLibrary) return { problem: 'insideLibrary' };
    if (holdsLibrary) return { problem: 'containsLibrary' };
    const songs = (await this.#options.knownSongsAt?.(target)) ?? null;
    if (songs !== null) return { problem: 'knownSongs', place: songs };
    if (await this.#options.overlapsOsu(target)) return { problem: 'overlapsOsu' };
    if (await this.#options.mustChooseOsu?.()) return { problem: 'chooseOsu' };
    if (await overlapsAny([target], this.#options.cacheDir)) return { problem: 'overlapsCache' };
    let entries: string[] | null = null;
    try {
      const info = await stat(target);
      if (!info.isDirectory()) return { problem: 'notFolder' };
      entries = await readdir(target);
    } catch {
      // Not there yet: it is created.
    }
    if (entries !== null && kind === 'reset') {
      const name = await ownNameIn(target);
      if (name !== null) return { problem: 'notEmpty', place: path.join(target, name) };
    } else if (entries !== null && !(await this.#isEmptyTarget(target))) {
      return { problem: 'notEmpty' };
    }
    if (!(await isWritable(target))) return { problem: 'notWritable' };
    if (freeBytes !== null && freeBytes < tree.bytes + spaceMargin(tree.bytes)) {
      return { problem: 'noSpace' };
    }
    return { problem: null };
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
      knownSongsAt: async (folder) => {
        const songs = (await this.#options.knownSongsAt?.(folder)) ?? null;
        return songs !== null && (await this.#mayReturnTo(target)) ? null : songs;
      },
    });

  /**
   * An earlier version let a library be chosen inside an osu! folder: when the settings that named
   * it are damaged, it can be chosen again.
   */
  async #mayReturnTo(target: string): Promise<boolean> {
    const choice = await readChoice(this.#options.settingsFile);
    if ('dir' in choice || choice.problem.kind !== 'damaged') return false;
    return (await this.#options.lookForOsu?.(await libraryPlaces(target)))?.inside === true;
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
      const waits = await this.#old.settle(true);
      const check = await this.#checkUse(target);
      if (check.problem !== null) {
        if (check.problem === 'knownSongs') throw problemError('knownSongs', check.place);
        throw new OrdError('BAD_REQUEST', USE_PROBLEM_MESSAGES[check.problem]);
      }
      const closed = await enterLibrary(check.target, this.#options, 'stay');
      if (closed !== null) {
        const code = closed.kind === 'unconfirmed' ? 'CANCELLED' : 'WRITE_FAILED';
        throw new OrdError(code, closedText(closed));
      }
      const { settingsFile } = this.#options;
      const previous = await readLibrarySettings(settingsFile);
      const isDefault = await sameFolder(check.target, this.#options.defaultDir);
      const dir = isDefault ? null : check.target;
      const givesUp =
        waits && !(await sameFolder(check.target, previous.dir ?? this.#options.defaultDir));
      if (givesUp) await this.#old.note(previous, check.target);
      await this.#write({ ...(waits && !givesUp ? previous : withoutMove(previous)), dir });
      try {
        this.#options.onSwitch(await this.#options.library.relocate(check.target, 'use'), 'use');
      } catch (error) {
        await this.#write(previous).catch((restoreError: unknown) =>
          this.#options.warn('The library setting could not be restored.', restoreError),
        );
        throw error;
      }
      if (givesUp) await this.#old.record(null).catch(() => {});
    });
  }

  async problem(again = false): Promise<LibraryProblem | null> {
    if (again && !this.#moving) await this.#problems.osuChanged(true);
    // While the library moves, the settings name the new folder before it is opened.
    return this.#moving ? null : this.#problems.current();
  }

  osuFoldersChanged(): Promise<void> {
    return this.#problems.osuChanged();
  }

  refuseWrites(places: readonly (keyof DataPaths)[]): Promise<void> {
    return this.#problems.refuseWrites(places);
  }

  writable(place: keyof DataPaths): Promise<boolean> {
    return this.#problems.writable(place);
  }

  /**
   * Exports that wait stay in the queue, as at a start: those made before the folder went missing
   * are of this library.
   */
  openChosen(): Promise<LibraryLocation> {
    return this.#change(async () => {
      await readLibrarySettings(this.#options.settingsFile);
      const dir = await resolveLibraryDir(this.#options, this.path);
      if (!(await sameFolder(dir, this.path))) {
        this.#options.onSwitch(await this.#options.library.relocate(dir, 'use'), 'use');
        return;
      }
      const problem = await this.#problems.lookAgain();
      if (problem !== null && problem.kind !== 'insideOsu') throw stillError(problem);
    }, this.#options.exportsBusy);
  }

  /** With what was confirmed since the file was read, or could not be written then. */
  #write(setting: LibrarySetting): Promise<void> {
    const { settingsFile, memory } = this.#options;
    const linkedFolders = [...new Set([...(setting.linkedFolders ?? []), ...memory.confirmed])];
    return writeLibrarySetting(
      settingsFile,
      linkedFolders.length === 0 ? setting : { ...setting, linkedFolders },
    );
  }

  async #moveTo(target: string, kind: Target): Promise<LibraryLocation> {
    if (this.#options.fixed) throw problemError('fixed');
    return this.#change(async () => {
      await this.#old.settle();
      const check = await this.#check(target, kind);
      if (check.problem !== null) throw problemError(check.problem, check.place);
      // The default folder under another spelling (case, a link) is used under its own, which
      // the next start looks for (and finds a renamed-aside copy of) by name.
      const isDefault = await sameFolder(check.target, this.#options.defaultDir);
      await this.#transfer(this.path, isDefault ? this.#options.defaultDir : check.target);
    });
  }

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

  /** Copies, checks and switches to `to`, then removes the old files (see the module comment). */
  async #transfer(from: string, to: string): Promise<void> {
    const { beforeStep, onProgress, settingsFile } = this.#options;
    const tree = await readTree(from);
    const osu = await this.#osuInLibrary(tree);
    if (osu !== null) throw problemError(osu.problem, osu.place);
    if (tree.links.length > 0) throw problemError('linkedFolder', path.join(from, tree.links[0]!));
    const total = tree.files.length;
    const previousSetting = await readLibrarySettings(settingsFile);
    const copy = await CopyMade.at(to);
    const copied = new Map<string, PairPrint>();
    const unflushed = new Set<string>();
    const holdBack = (folder: string): void => {
      for (const file of tree.files) {
        if (folderContains(folder, path.join(to, file.path), false)) unflushed.add(file.path);
      }
    };
    const places = { from: await placeAt(from), to: { folder: to, real: null } as Place };
    const refuseOthers = async (): Promise<void> => {
      const name = await ownNameIn(to, tree);
      if (name !== null) throw problemError('notEmpty', path.join(to, name));
    };
    const removeCopy = () => copy.remove(places, copied, this.#options.warn);
    try {
      await mkdir(to, { recursive: true });
      places.to = await placeAt(to);
      for (const dir of tree.dirs) await copy.addFolder(dir);

      const copying = new PhaseReporter('copy', total, tree.bytes, onProgress);
      for (const file of tree.files) {
        await beforeStep?.('copy', file.path);
        await copy.addFile(from, file.path);
        copying.step(file.size);
      }
      copying.end();

      const verifying = new PhaseReporter('verify', total, tree.bytes, onProgress);
      for (const file of tree.files) {
        await beforeStep?.('verify', file.path);
        const pair = [path.join(from, file.path), path.join(to, file.path)] as const;
        if (!(await flushFile(pair[1]))) unflushed.add(file.path);
        // Before the contents are read: a file that changes from here on is not removed.
        const print = await printPair(...pair);
        if (!(await sameContents(...pair)))
          throw new Error(`The copy of ${file.path} differs from the original.`);
        // None for a link to a file, which stays in the old folder.
        if (print !== null) copied.set(file.path, print);
        verifying.step(file.size);
      }
      verifying.end();
      for (const folder of copy.folders(tree)) {
        if (!(await flushFolder(folder))) holdBack(folder);
      }
    } catch (error) {
      await this.#old.tell(await removeCopy());
      throw moveError(error);
    }

    const isDefault = await sameFolder(to, this.#options.defaultDir);
    const id = randomUUID();
    const aside = asideName(from, id.slice(0, 8));
    const next: LibrarySetting = {
      ...previousSetting,
      dir: isDefault ? null : to,
      movedFrom: aside,
      moveId: id,
    };
    /** Whether the old folder was renamed to `aside`. */
    let renamed = false;
    try {
      // The setting names the verified copy before the old folder goes away: if the application
      // ends from here on, it opens a complete library (and removes the old folder at start).
      await beforeStep?.('settings');
      await refuseOthers();
      const { real: asideReal } = await placeRenamed(places.from, aside);
      const real = { from: places.from.real, to: places.to.real, aside: asideReal };
      const dirs = new Set(tree.dirs);
      await this.#old.record({ id, from, to, real, aside, files: copied, dirs }, unflushed);
      await this.#write(next);
      const settings = path.dirname(settingsFile);
      const written = [
        await flushFile(path.join(settings, MOVE_RECORD_FILE)),
        await flushFile(settingsFile),
        await flushFolder(settings),
      ];
      // Were the settings to name the old folder again, it would have to be whole.
      if (written.includes(false)) for (const file of tree.files) unflushed.add(file.path);
      await beforeStep?.('switch');
      await refuseOthers();
      const now = await readTree(from);
      const mayMove = now.others.length === 0 && osuInTree(now) === null;
      renamed = mayMove && (await this.#setAside(from, aside));
      await beforeStep?.('reopen');
      await copy.noteOpening();
      this.#options.onSwitch(await this.#options.library.relocate(to, 'move'), 'move');
    } catch (error) {
      if (await this.#rollBack(from, renamed ? aside : null, previousSetting)) {
        await this.#old.record(null).catch(() => {});
        await this.#old.tell(await removeCopy());
        throw moveError(error);
      }
      // The old folder is not back in place, or the setting does not name it: the verified copy
      // is the one complete library, so the move is completed instead.
      await this.#finishForward(to, next, error);
    }
    await this.#old.clean(true);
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
      await this.#write(previousSetting);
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
    const { beforeStep, library, onSwitch, warn } = this.#options;
    try {
      await beforeStep?.('forward');
      await this.#write(next);
      onSwitch(await library.relocate(to, 'move'), 'move');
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

  /** Goes on removing the old files of a move that the application ended in; never fails. */
  removeLeftover(): Promise<void> {
    if (!this.#moving) this.#cleaning = this.#old.start();
    return this.#cleaning;
  }

  /** See `library.leftBehind`. */
  async leftBehind(told: boolean): Promise<LeftBehind[]> {
    await this.#cleaning;
    if (!told) return this.#old.leftBehind();
    await this.#old.told();
    return [];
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
