/**
 * The library's asset folder: the files a look uses (pictures and videos of elements the user
 * adds), each kept once as `<sha256>.<ext>` under the hash of its content. Style profiles pack
 * them by that hash, and an import adds those it brings. Only checked files are written: the
 * name is made from the hash and the kind, never from anything the user typed.
 */

import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { assetEntryName } from '@ord/core';
import type { AssetRef } from '@ord/core';
import { writeFileAtomic } from '../atomic-write.ts';

type AssetKey = Pick<AssetRef, 'sha256' | 'type'>;

export class AssetFiles {
  readonly #folder: () => string;

  /** `folder` gives the folder (the library's, which can move). */
  constructor(folder: () => string) {
    this.#folder = folder;
  }

  #path(asset: AssetKey): string {
    return path.join(this.#folder(), path.posix.basename(assetEntryName(asset)));
  }

  /** The bytes of `asset`, or null when the folder does not have it. */
  async read(asset: AssetKey): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.#path(asset)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  /** Whether the folder has `asset`, of `bytes` bytes. */
  async has(asset: AssetKey, bytes: number): Promise<boolean> {
    try {
      return (await stat(this.#path(asset))).size === bytes;
    } catch {
      return false;
    }
  }

  /** Keeps `data` as `asset` (its hash already checked); nothing when it is there already. */
  async write(asset: AssetKey, data: Uint8Array): Promise<void> {
    if (await this.has(asset, data.length)) return;
    await mkdir(this.#folder(), { recursive: true });
    await writeFileAtomic(this.#path(asset), data);
  }
}
