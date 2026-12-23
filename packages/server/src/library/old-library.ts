/**
 * What becomes of the old folder after a library move. Only files that were copied, whose copy was
 * checked and that have not changed since are removed; everything else stays and is told once.
 *
 * `library-move.json` in the settings folder lists those files. It is written before the settings
 * name the copy, so that a start can finish what a move could not. Without it (a move by an
 * earlier version, a damaged file) an old file goes only when the library holds the same contents
 * at the same place.
 */

import { lstat, readdir, rename, rmdir, stat, unlink } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { LeftBehind, MoveProgress } from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { atomicTemporaryTarget } from '../fs/atomic-write.ts';
import { hashFile } from '../fs/file-hash.ts';
import { isLockError, retryWhileLocked } from '../fs/file-locks.ts';
import { isFolder } from '../fs/is-folder.ts';
import { sameFolder } from '../installs/folder-overlap.ts';
import { RENAME_RETRY_DELAYS_MS, nameBeforeAside, readLibrarySettings } from './library-setting.ts';
import type { LibrarySetting } from './library-setting.ts';
import { ignoresCaseIn } from './move-fs.ts';
import { MoveRecordFile } from './move-record.ts';
import type { CopiedFile, MoveRecord } from './move-record.ts';
import { PhaseReporter } from './move-progress.ts';
import { ownName } from './own-names.ts';

const NAMES_TOLD = 3;
const SCRATCH = path.basename(dataPaths('').scratch);

export interface OldLibraryOptions {
  settingsFile: string;
  defaultDir: string;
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
  move: MoveRecord | null;
}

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

  /**
   * Removes what a move is still to remove, only while the library is open in the folder the
   * setting names. Never fails: problems are logged, and the next start or move tries again.
   */
  async clean(report = false): Promise<void> {
    const { defaultDir, openLibrary, settingsFile, warn, writeSetting } = this.#options;
    try {
      const setting = await readLibrarySettings(settingsFile);
      if (setting.movedFrom === null) return;
      if (!(await sameFolder(openLibrary(), setting.dir ?? defaultDir))) return;
      const old = await this.#find(setting.movedFrom);
      const locked = old !== null && (await this.#empty(old, report));
      if (!locked) await writeSetting({ ...setting, movedFrom: null });
    } catch (error) {
      warn('The old library folder could not be tidied.', error);
    }
  }

  /** Rejects with OLD_LIBRARY_LEFT while files of an earlier move cannot be removed yet. */
  async settle(): Promise<void> {
    await this.clean();
    const { movedFrom } = await readLibrarySettings(this.#options.settingsFile);
    const old = movedFrom === null ? null : await this.#find(movedFrom);
    if (old === null) return;
    this.#options.warn(`The old folder of an earlier library move is still there: ${old.folder}`);
    throw new OrdError(
      'OLD_LIBRARY_LEFT',
      `The old folder of an earlier move is still there (${old.folder}).`,
    );
  }

  async #find(aside: string): Promise<OldFolder | null> {
    const { move: recorded } = await this.#record.read();
    const move = recorded?.aside === aside ? recorded : null;
    for (const folder of [aside, ...(move === null ? [] : [move.from])]) {
      if (!(await isFolder(folder))) continue;
      if (await sameFolder(folder, this.#options.openLibrary())) continue;
      return { folder, aside, move };
    }
    return null;
  }

  /** True when files are left only because another program holds them open. */
  async #empty(old: OldFolder, report: boolean): Promise<boolean> {
    const { move, aside } = old;
    const removal = new Removal(old, this.#options, report);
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
  readonly #reporter: PhaseReporter | null;
  #failed = false;

  constructor(old: OldFolder, options: OldLibraryOptions, report: boolean) {
    this.#old = old;
    this.#options = options;
    this.#library = options.openLibrary();
    const files = [...(old.move?.files.values() ?? [])];
    const bytes = files.reduce((sum, { size }) => sum + size, 0);
    this.#reporter = report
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
    const copied = move === null ? await isFolder(this.#copyOf(name)) : move.dirs.has(name);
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
      if (await this.#isCopied(name, copied)) await unlink(path.join(this.#old.folder, name));
      else this.kept.push(name);
    } catch (error) {
      this.#keep(name, error);
    }
    if (copied !== undefined) this.#reporter?.step(copied.size);
  }

  #copyOf(name: string): string {
    return path.join(this.#library, name);
  }

  async #isCopied(name: string, copied: CopiedFile | undefined): Promise<boolean> {
    const file = path.join(this.#old.folder, name);
    const now = await stat(file).catch(() => null);
    if (now?.isFile() !== true) return false;
    if (this.#old.move !== null) {
      if (copied === undefined || now.size !== copied.size || now.mtimeMs !== copied.mtimeMs)
        return false;
      return cutShort(name) || (await stat(this.#copyOf(name)).catch(() => null)) !== null;
    }
    const copy = await stat(this.#copyOf(name)).catch(() => null);
    if (copy?.isFile() !== true || copy.size !== now.size) return false;
    return (await hashFile(file)).sha256 === (await hashFile(this.#copyOf(name))).sha256;
  }

  #keep(name: string, error: unknown, mayBeLocked = true): void {
    if (mayBeLocked && isLockError(error)) this.locked = true;
    else this.kept.push(name);
    if (this.#failed) return;
    this.#failed = true;
    this.#options.warn('Some files of the old library folder could not be removed.', error);
  }
}

/** Left by a write or an import that ended early: a library removes its own when it opens. */
function cutShort(name: string): boolean {
  return name.split(path.sep)[0] === SCRATCH || atomicTemporaryTarget(path.basename(name)) !== null;
}
