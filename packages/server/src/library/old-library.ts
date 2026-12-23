// Removes the old files after a library move: only next to a copy that is the same now. The rest
// stays and is told once. `library-move.json` records the move, so that a start can go on with it.

import { lstat, readdir, rename } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { LeftBehind, MoveProgress } from '@ord/core';
import { OrdError } from '../errors.ts';
import { unreachable } from '../fs/failures.ts';
import { isLockError, retryWhileLocked } from '../fs/file-locks.ts';
import { isFolder } from '../fs/is-folder.ts';
import { overlapsAny, sameFolder } from '../installs/folder-overlap.ts';
import {
  RENAME_RETRY_DELAYS_MS,
  nameBeforeAside,
  readLibrarySettings,
  withoutMove,
} from './library-setting.ts';
import type { LibrarySetting } from './library-setting.ts';
import { ignoresCaseIn } from './move-fs.ts';
import { MoveRecordFile, firstOf, isWholeIn, leftIn } from './move-record.ts';
import type { MoveRecord, PartLibrary } from './move-record.ts';
import { PhaseReporter } from './move-progress.ts';
import { ownName } from './own-names.ts';
import { placeAt, removeEmptyFolder, removeTwin } from './remove-twin.ts';
import type { Place } from './remove-twin.ts';

export interface OldLibraryOptions {
  settingsFile: string;
  defaultDir: string;
  fixed: boolean;
  /** The library folder that is open. */
  openLibrary(): string;
  writeSetting(setting: LibrarySetting): Promise<void>;
  onProgress(progress: MoveProgress): void;
  /** For tests: runs before each file is removed. */
  beforeRemove(file: string): void | Promise<void>;
  warn(message: string, error?: unknown): void;
}

interface OldFolder {
  folder: string;
  /** See `Place`; undefined without a record of it. */
  real: string | null | undefined;
  aside: string;
  /** Null for a move by an earlier version, or when the record cannot be read. */
  move: MoveRecord | null;
}

/** What there is to do with the old folder the settings name. */
type Old =
  /** The user has gone back to it, or on to another library: nothing in it is removed any more. */
  | { state: 'void' }
  | { state: 'gone' }
  /** The library is open elsewhere than in `to`, the folder the settings name. */
  | { state: 'waiting'; to: string; away: boolean; reopened: boolean }
  | { state: 'ready'; old: OldFolder };

export class OldLibrary {
  readonly #options: OldLibraryOptions;
  readonly #record: MoveRecordFile;
  /** Copies that may not be on the disk yet: their old files stay until the next start. */
  #unflushed: ReadonlySet<string> = new Set();
  /** What `leftBehind` answered last. */
  #shown: readonly LeftBehind[] = [];

  constructor(options: OldLibraryOptions) {
    this.#options = options;
    this.#record = new MoveRecordFile(options.settingsFile, options.warn);
  }

  record(move: MoveRecord | null, unflushed: ReadonlySet<string> = new Set()): Promise<void> {
    this.#unflushed = unflushed;
    return this.#record.update((records) => ({ ...records, move }));
  }

  async leftBehind(): Promise<LeftBehind[]> {
    const { left } = await this.#record.read();
    const open = this.#options.openLibrary();
    const shown: LeftBehind[] = [];
    const answer: LeftBehind[] = [];
    for (const found of left) {
      const now = await this.#asOfNow(found, open);
      if (now === null) continue;
      shown.push(found);
      answer.push(now);
    }
    this.#shown = shown;
    return answer;
  }

  /** Null while there is nothing to say of it. */
  async #asOfNow(found: LeftBehind, open: string): Promise<LeftBehind | null> {
    const { what, folder } = found;
    const isGivenUp = what === 'part' || what === 'library';
    if (isGivenUp && (await sameFolder(found.complete, open))) return null;
    if (what === 'part' || (await isFolder(folder))) return found;
    // A start gives the default library its own name back (see `restoreAside`).
    const isBack = what === 'library' && (await sameFolder(nameBeforeAside(folder), open));
    return isBack ? { ...found, folder: open } : null;
  }

  /** Never fails: it comes with an error of its own to tell. */
  async tell(found: LeftBehind | null): Promise<void> {
    if (found === null) return;
    await this.#tell(found).catch((error: unknown) =>
      this.#options.warn(`What stays in ${found.folder} could not be noted.`, error),
    );
  }

  #tell(found: LeftBehind): Promise<void> {
    return this.#record.update((records) => ({
      ...records,
      left: withLeft(records.left, found),
    }));
  }

  told(): Promise<void> {
    const shown = this.#shown;
    return this.#record.update((records) => ({
      ...records,
      left: records.left.filter((found) => !isIn(shown, found)),
    }));
  }

  /** What a start does: `clean`, or a word about a part of a library that is open instead of it. */
  async start(): Promise<void> {
    const { settingsFile, openLibrary, warn } = this.#options;
    const setting = await readLibrarySettings(settingsFile).catch(() => null);
    if (setting?.movedFrom !== null) return this.clean();
    try {
      const { parts } = await this.#record.read();
      for (const part of parts) {
        const isOpen = await sameFolder(part.folder, openLibrary());
        if (isOpen) await this.#tell(await partIn(part));
        if (!isOpen && (await isFolder(part.folder))) continue;
        await this.#record.update((records) => ({
          ...records,
          parts: records.parts.filter(({ folder }) => folder !== part.folder),
        }));
      }
    } catch (error) {
      warn('The parts of earlier libraries could not be looked at.', error);
    }
  }

  /** Never fails: problems are logged, and the next start or move tries again. */
  async clean(inMove = false): Promise<void> {
    const { settingsFile, warn, writeSetting } = this.#options;
    try {
      const setting = await readLibrarySettings(settingsFile);
      if (setting.movedFrom === null) return;
      const found = await this.#look(setting, setting.movedFrom);
      if (found.state === 'waiting') {
        if (found.reopened) await this.#keepFrom(setting, setting.movedFrom);
        return;
      }
      if (found.state === 'ready' && (await this.#empty(found.old, inMove))) return;
      if (found.state === 'void') await this.giveUp(setting);
      if (found.state === 'gone') await this.record(null);
      await writeSetting(withoutMove(setting));
    } catch (error) {
      warn('The old library folder could not be tidied.', error);
    }
  }

  /**
   * Rejects while an earlier move is not over: a new one would forget its old folder. With
   * `mayGiveUp` true for one that waits for its new folder instead.
   */
  async settle(mayGiveUp = false): Promise<boolean> {
    await this.clean();
    const setting = await readLibrarySettings(this.#options.settingsFile);
    if (setting.movedFrom === null) return false;
    const found = await this.#look(setting, setting.movedFrom);
    if (found.state === 'waiting') {
      if (mayGiveUp) return true;
      if (found.away) throw unreachable(`The library folder ${found.to}`, 'nothing was changed');
      throw new OrdError(
        'WRITE_FAILED',
        `Your library in ${found.to} is not open, so nothing was changed. Choose Try again on the library screen first.`,
      );
    }
    if (found.state !== 'ready') return false;
    if (this.#unflushed.size > 0) {
      throw new OrdError(
        'RESTART_REQUIRED',
        'The old files of the last move are removed at the next start.',
      );
    }
    const { folder } = found.old;
    this.#options.warn(`The old folder of an earlier library move is still there: ${folder}`);
    throw new OrdError(
      'OLD_LIBRARY_LEFT',
      `The old folder of an earlier move is still there (${folder}).`,
    );
  }

  /** From here on only the folder set aside is cleaned, not the library opened in the old place. */
  async #keepFrom(setting: LibrarySetting, aside: string): Promise<void> {
    const { move } = (await this.#foldersOf(setting, aside))[0]!;
    if (move === null) {
      const { moveId, ...recordless } = setting;
      if (moveId !== undefined) await this.#options.writeSetting(recordless);
    } else if (move.reopened === undefined) {
      const reopened = { ...move, reopened: true as const };
      await this.#record.update((records) => ({ ...records, move: reopened }));
    }
  }

  /** Ends the move `setting` names for good, noting for the user where the library is. */
  async giveUp(setting: LibrarySetting): Promise<void> {
    if (setting.movedFrom === null) return;
    await this.note(setting);
    await this.record(null);
  }

  /** `chosen` is the library the user goes on with, when it is not the open one. */
  async note(setting: LibrarySetting, chosen?: string): Promise<void> {
    const { defaultDir } = this.#options;
    const aside = setting.movedFrom;
    if (aside === null) return;
    const folders = await this.#foldersOf(setting, aside);
    const recorded = folders[0]!.move;
    // The new folder under another name, which the user gave it.
    const renamed =
      chosen !== undefined &&
      recorded !== null &&
      !(await overlapsAny(
        folders.map(({ folder }) => folder),
        chosen,
      )) &&
      (await isWholeIn(chosen, recorded));
    const complete = renamed ? chosen : (recorded?.to ?? setting.dir ?? defaultDir);
    let found = false;
    for (const { folder, move } of folders) {
      if (!(await isFolder(folder))) continue;
      found = true;
      const files = firstOf(folder, await readdir(folder));
      const isWhole = move !== null && (await isWholeIn(folder, move));
      const left: LeftBehind = renamed
        ? { what: 'old', ...files }
        : { what: isWhole ? 'library' : 'part', ...files, complete };
      if (isWhole) {
        await this.#tell(left);
        continue;
      }
      const part = { folder, complete };
      await this.#record.update((records) => ({
        ...records,
        left: withLeft(records.left, left),
        parts: [...records.parts.filter((other) => other.folder !== folder), part],
      }));
    }
    if (!found && !renamed) await this.#tell(await partIn({ folder: aside, complete }));
  }

  /** Where the old library may be. */
  async #foldersOf(setting: LibrarySetting, aside: string): Promise<OldFolder[]> {
    const { move: recorded } = await this.#record.read();
    const move = recorded !== null && recorded.id === setting.moveId ? recorded : null;
    const set = { folder: aside, real: move?.real.aside, aside, move };
    if (setting.moveId === undefined || move?.reopened === true) return [set];
    return [set, { ...set, folder: move?.from ?? nameBeforeAside(aside), real: move?.real.from }];
  }

  async #look(setting: LibrarySetting, aside: string): Promise<Old> {
    const { defaultDir, fixed, openLibrary } = this.#options;
    const open = openLibrary();
    const folders = await this.#foldersOf(setting, aside);
    const { move } = folders[0]!;
    const from = move?.from ?? nameBeforeAside(aside);
    const reopened = await overlapsAny([from], open);
    // An empty library is made at the old name while the new place is away.
    if (reopened && !(await isFolder(aside))) return { state: 'void' };
    if (await overlapsAny([aside], open)) return { state: 'void' };
    const to = setting.dir ?? defaultDir;
    const away = !(await isFolder(to));
    if (fixed || away || reopened || !(await sameFolder(open, to)))
      return { state: 'waiting', to, away, reopened };
    if (move !== null && !(await sameFolder(move.to, to))) return { state: 'void' };
    for (const old of folders) if (await isFolder(old.folder)) return { state: 'ready', old };
    return { state: 'gone' };
  }

  /** True when files are left that go later: another program holds them, or see `#unflushed`. */
  async #empty(old: OldFolder, inMove: boolean): Promise<boolean> {
    const { move, aside } = old;
    const removal = new Removal(old, this.#options, inMove, this.#unflushed);
    await removal.run();
    const { kept, later } = removal;
    if (kept.length === 0) {
      await this.#record.update((records) => ({ ...records, move: later ? move : null }));
      return later;
    }
    const folder = old.folder === aside ? await this.#nameBack(aside) : old.folder;
    const found = leftIn('old', folder, kept)!;
    const known = isDeepStrictEqual(found, move?.told);
    await this.#record.update((records) => ({
      ...records,
      move: later && move !== null ? { ...move, told: found } : null,
      left: known ? records.left : withLeft(records.left, found),
    }));
    return later;
  }

  async #nameBack(aside: string): Promise<string> {
    const before = nameBeforeAside(aside);
    try {
      // POSIX systems rename a folder over an empty one.
      const taken = await lstat(before).then(
        () => true,
        (error: NodeJS.ErrnoException) => error.code !== 'ENOENT',
      );
      if (taken) return aside;
      await retryWhileLocked(() => rename(aside, before), { delaysMs: RENAME_RETRY_DELAYS_MS });
      return before;
    } catch (error) {
      this.#options.warn(`The old library folder ${aside} could not be renamed back.`, error);
      return aside;
    }
  }
}

function withLeft(left: LeftBehind[], found: LeftBehind): LeftBehind[] {
  return isIn(left, found) ? left : [...left, found];
}

function isIn(left: readonly LeftBehind[], found: LeftBehind): boolean {
  return left.some((other) => isDeepStrictEqual(other, found));
}

async function partIn({ folder, complete }: PartLibrary): Promise<LeftBehind> {
  const names = await readdir(folder).catch(() => []);
  return { what: 'part', ...firstOf(folder, names), complete };
}

/** One pass over an old folder. */
class Removal {
  readonly kept: string[] = [];
  later = false;
  readonly #old: OldFolder;
  readonly #options: OldLibraryOptions;
  readonly #library: string;
  readonly #unflushed: ReadonlySet<string>;
  readonly #inMove: boolean;
  readonly #reporter: PhaseReporter | null;
  #doomed: Place = { folder: '', real: null };
  #keeper: Place = { folder: '', real: null };
  /** Without files of their own to keep, the inner ones first. */
  readonly #folders: string[] = [];
  #failed = false;

  constructor(
    old: OldFolder,
    options: OldLibraryOptions,
    inMove: boolean,
    unflushed: ReadonlySet<string>,
  ) {
    this.#old = old;
    this.#options = options;
    this.#library = options.openLibrary();
    this.#inMove = inMove;
    this.#unflushed = unflushed;
    const files = [...(old.move?.files.values() ?? [])];
    const bytes = files.reduce((sum, [, [size]]) => sum + Number(size), 0);
    this.#reporter = inMove
      ? new PhaseReporter('remove', files.length, bytes, options.onProgress)
      : null;
  }

  async run(): Promise<void> {
    const { folder, real, move } = this.#old;
    this.#doomed = real === undefined ? await placeAt(folder) : { folder, real };
    const library = this.#library;
    this.#keeper = move === null ? await placeAt(library) : { folder: library, real: move.real.to };
    const ignoresCase = await ignoresCaseIn(folder);
    const own: [Dirent, string][] = [];
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const name = ownName(entry, ignoresCase);
      if (name === null) this.kept.push(entry.name);
      else own.push([entry, name]);
    }
    for (const [entry, name] of own) await this.#remove(entry, name);
    this.#reporter?.end();
    // An old library that still holds files has all its folders, so that it can be opened.
    if (!this.later) await this.#removeFolders();
  }

  async #remove(entry: Dirent, name: string): Promise<void> {
    if (!entry.isDirectory()) return this.#removeFile(name);
    const { move } = this.#old;
    const copied =
      move === null ? await isFolder(path.join(this.#library, name)) : move.dirs.has(name);
    if (!copied) {
      this.kept.push(name);
      return;
    }
    const before = this.kept.length;
    try {
      const entries = await readdir(path.join(this.#old.folder, name), { withFileTypes: true });
      for (const child of entries) await this.#remove(child, path.join(name, child.name));
      if (this.kept.length === before) this.#folders.push(name);
    } catch (error) {
      this.#keep(name, error);
    }
  }

  async #removeFolders(): Promise<void> {
    const held = new Set<string>();
    for (const name of this.#folders) {
      if (held.has(name) || !(await this.#removeFolder(name))) held.add(path.dirname(name));
    }
    if (this.kept.length === 0 && held.size === 0) await this.#removeFolder('');
  }

  async #removeFolder(name: string): Promise<boolean> {
    try {
      const removed = await removeEmptyFolder(name, this.#doomed);
      if (!removed && name !== '') this.kept.push(name);
      return removed;
    } catch (error) {
      const held = await readdir(path.join(this.#old.folder, name));
      if (name === '' && held.length > 0) this.kept.push(...held);
      else if (name !== '' || isLockError(error)) this.#keep(name, error, held.length === 0);
      return false;
    }
  }

  async #removeFile(name: string): Promise<void> {
    const { move } = this.#old;
    const compared = move?.files.get(name) ?? null;
    try {
      await this.#options.beforeRemove(name);
      if (this.#unflushed.has(name)) this.later = true;
      else if (move !== null && compared === null) this.kept.push(name);
      else {
        const sides = { doomed: this.#doomed, keeper: this.#keeper };
        const why = await removeTwin(name, sides, { compared, again: !this.#inMove });
        if (why !== null) this.#keep(name, why, false);
      }
    } catch (error) {
      this.#keep(name, error);
    }
    if (compared !== null) this.#reporter?.step(Number(compared[1][0]));
  }

  #keep(name: string, error: unknown, mayBeLocked = true): void {
    if (mayBeLocked && isLockError(error)) this.later = true;
    else this.kept.push(name);
    if (this.#failed) return;
    this.#failed = true;
    this.#options.warn('Some files of the old library folder could not be removed.', error);
  }
}
