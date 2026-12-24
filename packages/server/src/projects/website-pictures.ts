/**
 * The website pictures projects keep: copies in the library, which clearing the API cache does not
 * delete and which move with the library. They are not the user's assets.
 */

import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, rm, rmdir, utimes } from 'node:fs/promises';
import path from 'node:path';
import { IMAGE_TYPES, assetEntryName } from '@ord/core';
import type { ImageType, PictureAnswer } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { requireReachable } from '../fs/reachable.ts';
import { pictureFileName, removeUnusedPictures } from '../osu-api/pictures.ts';
import type { PictureStore } from '../osu-api/pictures.ts';

/** Makes `folder`, not those above it (the library is not made anew); whether it was made. */
function makeFolder(folder: string): Promise<boolean> {
  return mkdir(folder).then(
    () => true,
    (error: unknown) => {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      return false;
    },
  );
}

/** Dates `file` as used now; false when it is not there. */
function touch(file: string): Promise<boolean> {
  const now = new Date();
  return utimes(file, now, now).then(
    () => true,
    () => false,
  );
}

/** Whether anything is at `file`, readable or not. */
function isThere(file: string): Promise<boolean> {
  return lstat(file).then(
    () => true,
    (error: unknown) => (error as NodeJS.ErrnoException).code !== 'ENOENT',
  );
}

export interface WebsitePictureOptions {
  /** The folder in the library as it is now; created when the first picture is kept. */
  folder(): string;
  /** Where a picture is had from, in the cache or downloaded. */
  pictures: Pick<PictureStore, 'download' | 'keptBytes'>;
  refuseWrites?(): Promise<void>;
}

export class WebsitePictures {
  readonly #options: WebsitePictureOptions;
  /** The last copying or cleaning asked for: each waits for the one before. */
  #last: Promise<unknown> = Promise.resolve();

  constructor(options: WebsitePictureOptions) {
    this.#options = options;
  }

  /** Copies the picture at each of `urls` into the library; answers as `PictureStore.download`. */
  async keep(urls: readonly string[]): Promise<PictureAnswer[]> {
    await this.#options.refuseWrites?.();
    const had = await this.#options.pictures.download(urls);
    return this.#inTurn(async () => {
      const answers: PictureAnswer[] = [];
      for (const [index, url] of urls.entries()) {
        const told = had[index] ?? null;
        answers.push(typeof told === 'string' ? await this.#copy(url) : told);
      }
      return answers;
    });
  }

  /**
   * Copies `pictures`, files the caller has checked against their hashes, into the library and
   * does `next` before any cleaning: when a copy or `next` fails, none that was not there stays.
   */
  async add(
    pictures: readonly { sha256: string; type: ImageType; file: string }[],
    next: () => Promise<void>,
  ): Promise<void> {
    if (pictures.length === 0) return next();
    await this.#inTurn(async () => {
      await this.#options.refuseWrites?.();
      const folder = await this.#reachable('nothing was imported');
      const added: string[] = [];
      let made = false;
      try {
        made = await makeFolder(folder);
        for (const picture of pictures) {
          const file = path.join(folder, pictureFileName(picture));
          // One cut short, or changed since, is written again.
          if ((await this.bytes(picture.sha256)) !== null) await touch(file);
          else {
            const there = await isThere(file);
            await writeFileAtomic(file, await readFile(picture.file));
            if (!there) added.push(file);
          }
        }
        await next();
      } catch (error) {
        for (const file of added) await rm(file, { force: true }).catch(() => {});
        if (made) await rmdir(folder).catch(() => {});
        throw filesystemFailure(error, 'nothing was imported', 'both') ?? error;
      }
    });
  }

  /** The folder as it is now; nothing is made where a library on a drive that was taken out was. */
  async #reachable(done: string): Promise<string> {
    const folder = this.#options.folder();
    await requireReachable(folder, 'The library folder', done);
    return folder;
  }

  /** Resolves once the copying and cleaning asked for until now have ended. */
  idle(): Promise<unknown> {
    return this.#last;
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#last.then(work);
    this.#last = done.catch(() => {});
    return done;
  }

  async #copy(url: string): Promise<string | null> {
    // Again for each picture: a move of the library may have begun since the last one.
    await this.#options.refuseWrites?.();
    const picture = await this.#options.pictures.keptBytes(url);
    if (picture === null) return null;
    // Asked for each picture: the library may be moved while others are copied.
    const folder = await this.#reachable('the website data was not kept');
    const file = path.join(folder, pictureFileName(picture));
    // One already there counts as used now, and is not written again.
    if (!(await touch(file))) {
      await makeFolder(folder);
      await writeFileAtomic(file, picture.bytes);
    }
    return picture.sha256;
  }

  /**
   * The kept picture of hash `sha256` and its file; null when there is none, or its bytes are
   * not the ones named.
   */
  async bytes(
    sha256: string,
  ): Promise<{ type: ImageType; bytes: Uint8Array; file: string } | null> {
    for (const type of IMAGE_TYPES) {
      const name = path.basename(assetEntryName({ sha256, type }));
      const file = path.join(this.#options.folder(), name);
      const bytes = await readFile(file).catch(() => null);
      if (bytes === null) continue;
      const named = createHash('sha256').update(bytes).digest('hex') === sha256;
      return named ? { type, bytes, file } : null;
    }
    return null;
  }

  /**
   * As `PictureStore.prune`, on the library's folder; the days count from the last cleaning that
   * found the picture named. Fails, nothing removed, when the library is another one after
   * `inUse` was read.
   */
  prune(inUse: () => Promise<Iterable<string>>, now = Date.now()): Promise<number> {
    // A copy made between a file's date being read and its removal would be lost.
    return this.#inTurn(() => {
      const folder = this.#options.folder();
      const used = async () => {
        const names = await inUse();
        if (this.#options.folder() !== folder) throw new Error('The library folder changed.');
        return names;
      };
      return removeUnusedPictures(folder, used, now, { renew: true });
    });
  }
}
