import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { LeftBehind } from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import type { PairPrint } from './file-print.ts';
import type { Tree } from './move-fs.ts';
import { leftIn } from './move-record.ts';
import { removeEmptyFolder, removeTwin } from './remove-twin.ts';
import type { Place } from './remove-twin.ts';

/** What a move has made in the new folder, for when it fails: nothing else there is removed. */
export class CopyMade {
  readonly files: string[] = [];
  /** Folders that were not there before, innermost first. */
  readonly #made: readonly string[];

  private constructor(made: readonly string[]) {
    this.#made = made;
  }

  static async at(to: string): Promise<CopyMade> {
    const made: string[] = [];
    for (let folder = to; path.dirname(folder) !== folder; folder = path.dirname(folder)) {
      if ((await stat(folder).catch(() => null)) !== null) break;
      made.push(folder);
    }
    return new CopyMade(made);
  }

  /** Every folder that holds the name of something the move made. */
  folders(tree: Tree, to: string): string[] {
    const inside = ['', ...tree.dirs].map((dir) => path.join(to, dir));
    return [...inside, ...this.#made.map((folder) => path.dirname(folder))];
  }

  /**
   * Removes each copy that `from` still holds the original of; the answer is what stays.
   * `compared`: see `MoveRecord.files`.
   */
  async remove(
    { from, to }: { from: Place; to: Place },
    tree: Tree,
    compared: ReadonlyMap<string, PairPrint>,
    warn: (message: string, error?: unknown) => void,
  ): Promise<LeftBehind | null> {
    const kept: string[] = [];
    let first: unknown;
    for (const file of this.files) {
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
    // Opening the copy may have made folders the library did not hold.
    const { root: _, ...opened } = dataPaths('');
    for (const folder of [...tree.dirs.toReversed(), ...Object.values(opened)]) {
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
