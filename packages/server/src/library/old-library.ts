// Removes the old files after a library move: only next to a copy that is the same now. The rest
// stays and is told once. `library-move.json` records the move, so that a start can go on with it.

import { lstat, readdir, rename, rmdir, unlink } from 'node:fs/promises';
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
import { printPair, sameContents, samePair } from './file-print.ts';
import { ignoresCaseIn } from './move-fs.ts';
import { MoveRecordFile } from './move-record.ts';
import type { MoveRecord } from './move-record.ts';
import { PhaseReporter } from './move-progress.ts';
import { ownName } from './own-names.ts';

const NAMES_TOLD = 3;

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

  constructor(options: OldLibraryOptions) {
    this.#options = options;
    this.#record = new MoveRecordFile(options.settingsFile, options.warn);
  }

  record(move: MoveRecord | null): Promise<void> {
    return this.#record.update(({ left }) => ({ move, left }));
  }

  async leftBehind(): Promise<LeftBehind[]> {
    return (await this.#record.read()).left;
  }

  told(): Promise<void> {
    return this.#record.update(({ move }) => ({ move, left: [] }));
  }

  /** Never fails: problems are logged, and the next start or move tries again. */
  async clean(inMove = false): Promise<void> {
    const { settingsFile, warn, writeSetting } = this.#options;
    try {
      const setting = await readLibrarySettings(settingsFile);
      if (setting.movedFrom === null) return;
      const found = await this.#look(setting, setting.movedFrom);
      if (found.state === 'waiting') {
        // Without its id the move has no record, and only the folder set aside is ever cleaned.
        const { moveId, ...recordless } = setting;
        if (found.reopened && moveId !== undefined) await writeSetting(recordless);
        return;
      }
      if (found.state === 'ready' && (await this.#empty(found.old, inMove))) return;
      await writeSetting(withoutMove(setting));
      if (found.state !== 'ready') await this.record(null);
    } catch (error) {
      warn('The old library folder could not be tidied.', error);
    }
  }

  /** Rejects while an earlier move is not over: a new one would forget its old folder. */
  async settle(): Promise<void> {
    await this.clean();
    const setting = await readLibrarySettings(this.#options.settingsFile);
    if (setting.movedFrom === null) return;
    const found = await this.#look(setting, setting.movedFrom);
    if (found.state === 'waiting') {
      if (found.away) throw unreachable(`The library folder ${found.to}`, 'nothing was changed');
      throw new OrdError(
        'WRITE_FAILED',
        `Your library in ${found.to} is not open, so nothing was changed. Choose Try again on the library screen first.`,
      );
    }
    if (found.state !== 'ready') return;
    const { folder } = found.old;
    this.#options.warn(`The old folder of an earlier library move is still there: ${folder}`);
    throw new OrdError(
      'OLD_LIBRARY_LEFT',
      `The old folder of an earlier move is still there (${folder}).`,
    );
  }

  /** The user chose another library than the one `setting` names: its move is not gone on with. */
  async giveUp(setting: LibrarySetting): Promise<void> {
    if (setting.movedFrom === null) return;
    await this.record(null).catch((error: unknown) =>
      this.#options.warn('The record of a library move could not be removed.', error),
    );
  }

  async #look(setting: LibrarySetting, aside: string): Promise<Old> {
    const { defaultDir, fixed, openLibrary } = this.#options;
    const open = openLibrary();
    const { move: recorded } = await this.#record.read();
    const move = recorded !== null && recorded.id === setting.moveId ? recorded : null;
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
    for (const folder of setting.moveId === undefined ? [aside] : [aside, from]) {
      if (await isFolder(folder)) return { state: 'ready', old: { folder, aside, move } };
    }
    return { state: 'gone' };
  }

  /** True when files are left only because another program holds them open. */
  async #empty(old: OldFolder, inMove: boolean): Promise<boolean> {
    const { move, aside } = old;
    const removal = new Removal(old, this.#options, inMove);
    await removal.run();
    const { kept, locked } = removal;
    if (kept.length === 0) {
      await this.#record.update(({ left }) => ({ move: locked ? move : null, left }));
      return locked;
    }
    const folder = old.folder === aside ? await this.#nameBack(aside) : old.folder;
    const found = { folder, names: kept.slice(0, NAMES_TOLD), count: kept.length };
    const known = isDeepStrictEqual(found, move?.told);
    await this.#record.update(({ left }) => ({
      move: locked && move !== null ? { ...move, told: found } : null,
      left: known ? left : [...left, found],
    }));
    return locked;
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

/** One pass over an old folder. */
class Removal {
  readonly kept: string[] = [];
  locked = false;
  readonly #old: OldFolder;
  readonly #options: OldLibraryOptions;
  readonly #library: string;
  readonly #inMove: boolean;
  readonly #reporter: PhaseReporter | null;
  #failed = false;

  constructor(old: OldFolder, options: OldLibraryOptions, inMove: boolean) {
    this.#old = old;
    this.#options = options;
    this.#library = options.openLibrary();
    this.#inMove = inMove;
    const files = [...(old.move?.files.values() ?? [])];
    const bytes = files.reduce((sum, { copy: [size] }) => sum + Number(size), 0);
    this.#reporter = inMove
      ? new PhaseReporter('remove', files.length, bytes, options.onProgress)
      : null;
  }

  async run(): Promise<void> {
    const { folder } = this.#old;
    const ignoresCase = await ignoresCaseIn(folder);
    const own: [Dirent, string][] = [];
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const name = ownName(entry, ignoresCase);
      if (name === null) this.kept.push(entry.name);
      else own.push([entry, name]);
    }
    for (const [entry, name] of own) await this.#remove(entry, name);
    this.#reporter?.end();
    if (this.kept.length === 0 && !this.locked) await this.#removeFolder('');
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
    const lockedBefore = this.locked;
    this.locked = false;
    try {
      const entries = await readdir(path.join(this.#old.folder, name), { withFileTypes: true });
      for (const child of entries) await this.#remove(child, path.join(name, child.name));
      if (this.kept.length === before && !this.locked) await this.#removeFolder(name);
    } catch (error) {
      this.#keep(name, error);
    }
    this.locked ||= lockedBefore;
  }

  async #removeFolder(name: string): Promise<void> {
    const folder = path.join(this.#old.folder, name);
    try {
      await rmdir(folder);
    } catch (error) {
      const held = await readdir(folder);
      if (name === '' && held.length > 0) this.kept.push(...held);
      else if (name !== '' || isLockError(error)) this.#keep(name, error, held.length === 0);
    }
  }

  async #removeFile(name: string): Promise<void> {
    const copied = this.#old.move?.files.get(name);
    try {
      await this.#options.beforeRemove(name);
      if (await this.#isCopied(name)) await unlink(path.join(this.#old.folder, name));
      else this.kept.push(name);
    } catch (error) {
      this.#keep(name, error);
    }
    if (copied !== undefined) this.#reporter?.step(Number(copied.copy[0]));
  }

  async #isCopied(name: string): Promise<boolean> {
    const files = [path.join(this.#old.folder, name), path.join(this.#library, name)] as const;
    const now = await printPair(...files);
    if (now === null) return false;
    if (this.#old.move !== null) {
      const compared = this.#old.move.files.get(name);
      if (compared === undefined || !samePair(compared, now)) return false;
      if (this.#inMove) return true;
    }
    // Times can be set, and a copy the disk had not taken yet may be lost when the power goes.
    if (!(await sameContents(...files))) return false;
    const after = await printPair(...files);
    return after !== null && samePair(after, now);
  }

  #keep(name: string, error: unknown, mayBeLocked = true): void {
    if (mayBeLocked && isLockError(error)) this.locked = true;
    else this.kept.push(name);
    if (this.#failed) return;
    this.#failed = true;
    this.#options.warn('Some files of the old library folder could not be removed.', error);
  }
}
