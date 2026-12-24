/**
 * The website pictures projects keep: copies in the library, which clearing the API cache does not
 * delete and which move with the library. They are not the user's assets.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, utimes } from 'node:fs/promises';
import path from 'node:path';
import { IMAGE_TYPES, assetEntryName } from '@ord/core';
import type { ImageType, PictureAnswer } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { pictureFileName, removeUnusedPictures } from '../osu-api/pictures.ts';
import type { PictureStore } from '../osu-api/pictures.ts';

export interface WebsitePictureOptions {
  /** The folder in the library as it is now; created when the first picture is kept. */
  folder(): string;
  /** Where a picture is had from, in the cache or downloaded. */
  pictures: Pick<PictureStore, 'download' | 'keptBytes'>;
  refuseWrites?(): Promise<void>;
}

export class WebsitePictures {
  readonly #options: WebsitePictureOptions;

  constructor(options: WebsitePictureOptions) {
    this.#options = options;
  }

  /** Copies the picture at each of `urls` into the library; answers as `PictureStore.download`. */
  async keep(urls: readonly string[]): Promise<PictureAnswer[]> {
    await this.#options.refuseWrites?.();
    const had = await this.#options.pictures.download(urls);
    const folder = this.#options.folder();
    const answers: PictureAnswer[] = [];
    for (const [index, url] of urls.entries()) {
      const told = had[index] ?? null;
      answers.push(typeof told === 'string' ? await this.#copy(folder, url) : told);
    }
    return answers;
  }

  async #copy(folder: string, url: string): Promise<string | null> {
    const picture = await this.#options.pictures.keptBytes(url);
    if (picture === null) return null;
    const file = path.join(folder, pictureFileName(picture));
    const now = new Date();
    // One already there counts as used now, and is not written again.
    const there = await utimes(file, now, now).then(
      () => true,
      () => false,
    );
    if (!there) {
      await mkdir(folder, { recursive: true });
      await writeFileAtomic(file, picture.bytes);
    }
    return picture.sha256;
  }

  /** The kept picture of hash `sha256`; null when there is none, or its bytes are not the ones named. */
  async bytes(sha256: string): Promise<{ type: ImageType; bytes: Uint8Array } | null> {
    for (const type of IMAGE_TYPES) {
      const name = path.basename(assetEntryName({ sha256, type }));
      const bytes = await readFile(path.join(this.#options.folder(), name)).catch(() => null);
      if (bytes === null) continue;
      return createHash('sha256').update(bytes).digest('hex') === sha256 ? { type, bytes } : null;
    }
    return null;
  }

  /**
   * As `PictureStore.prune`, on the library's folder; the days count from the last cleaning that
   * found the picture named.
   */
  prune(inUse: () => Promise<Iterable<string>>, now = Date.now()): Promise<number> {
    return removeUnusedPictures(this.#options.folder(), inUse, now, { renew: true });
  }
}
