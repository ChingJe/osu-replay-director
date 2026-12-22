/**
 * The library's asset folder: the files a look uses (pictures and videos of elements the user
 * adds), each kept once as `<sha256>.<ext>` under the hash of its content. Layout presets pack
 * them by that hash, and an import adds those it brings. Only checked files take their place:
 * an import streams each file to a temporary file in the folder, which is renamed to its name
 * only once the whole layout preset passed (and removed otherwise). Names are made from the hash and
 * the kind, never from anything the user typed.
 */

import { randomBytes } from 'node:crypto';
import { mkdir, rename, rm, rmdir, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import { assetEntryName } from '@ord/core';
import type { AssetRef, LayoutPresetAsset } from '@ord/core';

type AssetKey = Pick<AssetRef, 'sha256' | 'type'>;

/** The prefix of the temporary files of imports in progress. */
export const TEMPORARY_PREFIX = '.ord-import-';

/** Files being added to the folder: written to temporary files, then kept or dropped. */
export interface AssetImport {
  /** Where to write `asset` while it is checked (a file that does not exist yet). */
  target(asset: LayoutPresetAsset): string;
  /** Gives each file written its name (one the folder already had is left as it was). */
  keep(): Promise<void>;
  /** Removes the files written. */
  drop(): Promise<void>;
}

export class AssetFiles {
  readonly #folder: () => string;
  readonly #refuseWrites: () => Promise<void>;

  /** `folder` gives the folder (the library's, which can move). */
  constructor(folder: () => string, refuseWrites: () => Promise<void> = async () => {}) {
    this.#folder = folder;
    this.#refuseWrites = refuseWrites;
  }

  /** The file `asset` is kept in (whether or not the folder has it). */
  file(asset: AssetKey): string {
    return path.join(this.#folder(), path.posix.basename(assetEntryName(asset)));
  }

  /** Whether the folder has `asset`, of `bytes` bytes. */
  async has(asset: AssetKey, bytes: number): Promise<boolean> {
    try {
      return (await stat(this.file(asset))).size === bytes;
    } catch {
      return false;
    }
  }

  /**
   * Whether the folder has `asset`, of `bytes` bytes, marking it as just used when it does: a
   * file is never removed as unused for a while after it was last claimed (see
   * `AssetLibrary.removeUnused`), so that a file about to be referred to is kept.
   */
  async claim(asset: AssetKey, bytes: number): Promise<boolean> {
    if (!(await this.has(asset, bytes))) return false;
    try {
      await this.#refuseWrites();
    } catch {
      return true;
    }
    const now = new Date();
    try {
      await utimes(this.file(asset), now, now);
      return true;
    } catch {
      // Removed meanwhile.
      return false;
    }
  }

  /** Starts adding files (the folder is made if needed). */
  async begin(): Promise<AssetImport> {
    await this.#refuseWrites();
    const folder = this.#folder();
    // A folder made only for this import is removed again if nothing was kept in it.
    const made = (await mkdir(folder, { recursive: true })) !== undefined;
    const tidy = async (): Promise<void> => {
      if (made) await rmdir(folder).catch(() => undefined);
    };
    const run = randomBytes(6).toString('hex');
    const written: { asset: LayoutPresetAsset; file: string }[] = [];
    const drop = async (): Promise<void> => {
      for (const { file } of written.splice(0)) await rm(file, { force: true });
      await tidy();
    };
    return {
      target: (asset) => {
        const file = path.join(folder, `${TEMPORARY_PREFIX}${run}-${asset.sha256}`);
        written.push({ asset, file });
        return file;
      },
      keep: async () => {
        try {
          for (const { asset, file } of written) {
            if (await this.claim(asset, asset.bytes)) await rm(file, { force: true });
            else await rename(file, this.file(asset));
          }
          written.length = 0;
        } finally {
          await drop();
        }
      },
      drop,
    };
  }
}
