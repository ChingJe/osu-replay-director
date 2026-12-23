import { rmdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { dataPaths } from '../data-dir.ts';
import type { Tree } from './move-fs.ts';

/** What a move has made in the new folder, for when it fails: nothing else there is removed. */
export class CopyMade {
  readonly files: string[] = [];
  readonly #to: string;
  /** Folders that were not there before, innermost first. */
  readonly #made: readonly string[];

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

  async remove(tree: Tree, warn: (message: string, error?: unknown) => void): Promise<void> {
    let failed = false;
    for (const file of this.files) {
      await unlink(path.join(this.#to, file)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT' || failed) return;
        failed = true;
        warn('The copy of a failed library move could not be removed.', error);
      });
    }
    // Opening the copy may have made folders the library did not hold.
    const { root: _, ...opened } = dataPaths(this.#to);
    const copied = tree.dirs.map((dir) => path.join(this.#to, dir)).reverse();
    for (const folder of [...copied, ...Object.values(opened), ...this.#made]) {
      await rmdir(folder).catch(() => {});
    }
  }
}
