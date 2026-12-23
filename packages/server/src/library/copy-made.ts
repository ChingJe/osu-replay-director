import { constants, copyFile, lstat, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { LeftBehind } from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import type { PairPrint } from './file-print.ts';
import type { Tree } from './move-fs.ts';
import { problemError } from './move-problem.ts';
import { leftIn } from './move-record.ts';
import { removeEmptyFolder, removeTwin } from './remove-twin.ts';
import type { Place } from './remove-twin.ts';

function inTheWay(error: unknown, place: string): unknown {
  return (error as NodeJS.ErrnoException).code === 'EEXIST'
    ? problemError('notEmpty', place)
    : error;
}

async function isEmptyFolder(folder: string): Promise<boolean> {
  return (await lstat(folder)).isDirectory() && (await readdir(folder)).length === 0;
}

/** What a move has made in the new folder, for when it fails: nothing else there is removed. */
export class CopyMade {
  readonly #files: string[] = [];
  readonly #to: string;
  /** `to` and those above it that were not there before, innermost first. */
  readonly #made: readonly string[];
  /** Made in `to`, by path relative to it, parents before their children. */
  readonly #folders: string[] = [];

  private constructor(to: string, made: readonly string[]) {
    this.#to = to;
    this.#made = made;
  }

  static async at(to: string): Promise<CopyMade> {
    const made: string[] = [];
    for (let folder = to; path.dirname(folder) !== folder; folder = path.dirname(folder)) {
      if ((await stat(folder).catch(() => null)) !== null) break;
      made.push(folder);
    }
    return new CopyMade(to, made);
  }

  /** A folder at the top of the library may be there already when it is empty. */
  async makeFolder(name: string): Promise<void> {
    const folder = path.join(this.#to, name);
    const made = await mkdir(folder, { recursive: true }).catch((error: unknown) => {
      throw inTheWay(error, folder);
    });
    if (made !== undefined) this.#folders.push(name);
    else if (path.dirname(name) === '.' && !(await isEmptyFolder(folder))) {
      throw problemError('notEmpty', folder);
    }
  }

  async copyFile(from: string, name: string): Promise<void> {
    const file = path.join(this.#to, name);
    await copyFile(path.join(from, name), file, constants.COPYFILE_EXCL).catch((error: unknown) => {
      throw inTheWay(error, file);
    });
    this.#files.push(name);
  }

  /** Before a library is opened in `to`, which makes the folders it lacks. */
  async noteOpening(): Promise<void> {
    const { root: _, ...folders } = dataPaths('');
    for (const name of Object.values(folders)) {
      const isThere = await lstat(path.join(this.#to, name)).catch(() => null);
      if (isThere === null) this.#folders.push(name);
    }
  }

  /** Every folder that holds the name of something the move made. */
  folders(tree: Tree): string[] {
    const inside = ['', ...tree.dirs].map((dir) => path.join(this.#to, dir));
    return [...inside, ...this.#made.map((folder) => path.dirname(folder))];
  }

  /**
   * Removes each copy that `from` still holds the original of; the answer is what stays.
   * `compared`: see `MoveRecord.files`.
   */
  async remove(
    { from, to }: { from: Place; to: Place },
    compared: ReadonlyMap<string, PairPrint>,
    warn: (message: string, error?: unknown) => void,
  ): Promise<LeftBehind | null> {
    const kept: string[] = [];
    let first: unknown;
    for (const file of this.#files) {
      const pair = compared.get(file);
      const print: PairPrint | null = pair === undefined ? null : [pair[1], pair[0]];
      const sides = { doomed: to, keeper: from };
      const why = await removeTwin(file, sides, { compared: print, again: false }).catch(
        (error: unknown) => error,
      );
      if (why === null) continue;
      first ??= why;
      kept.push(file);
    }
    if (kept.length > 0) warn(`${kept.length} copies of a failed library move stay.`, first);
    for (const folder of this.#folders.toReversed()) {
      await removeEmptyFolder(folder, to).catch(() => {});
    }
    let real = to.real;
    for (const folder of this.#made) {
      await removeEmptyFolder('', { folder, real }).catch(() => {});
      real = real === null ? null : path.dirname(real);
    }
    return leftIn('copies', to.folder, kept);
  }
}
