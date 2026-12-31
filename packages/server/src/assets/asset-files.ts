// Each file a look uses is kept once, as `<sha256>.<ext>`: names come from the hash and the kind,
// never from anything the user typed.

import { randomBytes } from 'node:crypto';
import { mkdir, rename, rm, rmdir, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import { assetEntryName } from '@ord/core';
import type { AssetRef, LayoutPresetAsset } from '@ord/core';

type AssetKey = Pick<AssetRef, 'sha256' | 'type'>;

export const TEMPORARY_PREFIX = '.ord-import-';

export interface AssetImport {
  target(asset: LayoutPresetAsset): string;
  keep(): Promise<void>;
  drop(): Promise<void>;
  /** Removes the files `keep` added; one that was there before stays. */
  takeBack(): Promise<void>;
}

export class AssetFiles {
  readonly #folder: () => string;
  readonly #refuseWrites: () => Promise<void>;

  /** `folder` gives the folder (the library's, which can move). */
  constructor(folder: () => string, refuseWrites: () => Promise<void> = async () => {}) {
    this.#folder = folder;
    this.#refuseWrites = refuseWrites;
  }

  file(asset: AssetKey): string {
    return path.join(this.#folder(), path.posix.basename(assetEntryName(asset)));
  }

  async has(asset: AssetKey, bytes: number): Promise<boolean> {
    try {
      return (await stat(this.file(asset))).size === bytes;
    } catch {
      return false;
    }
  }

  /**
   * Whether the folder has `asset` of `bytes` bytes; marks it as just used so that it is not
   * removed as unused for a while (see `AssetLibrary.removeUnused`).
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
    const placed: string[] = [];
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
            else {
              await rename(file, this.file(asset));
              placed.push(this.file(asset));
            }
          }
          written.length = 0;
        } finally {
          await drop();
        }
      },
      drop,
      takeBack: async () => {
        for (const file of placed.splice(0)) await rm(file, { force: true });
        await tidy();
      },
    };
  }
}
