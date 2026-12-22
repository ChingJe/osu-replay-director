/**
 * The file an export writes. The video is written to `<name>.mp4.part` beside its final place and
 * renamed to `<name>.mp4` only when complete, so that a half-written file never looks finished
 * and an interrupted export leaves only a `.part` file (deleted with the job, or by "Clear
 * temporary files"). A complete video whose renaming is refused stays in its `.part` file until
 * its job is removed ({@link UnnamedVideoError}). Names are unique: when `<name>.mp4` (or its `.part`) exists,
 * ` (2)`, ` (3)`, … is added before the extension; the `.part` file is created exclusively, so
 * two exports never pick the same name. The files that go beside the video have its name too, so a
 * name is free only when theirs are.
 */

import { constants, copyFile, lstat, mkdir, open, rename, rm, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { isLockError, retryWhileLocked } from '../fs/file-locks.ts';

const VIDEO_EXTENSION = '.mp4';
const PART_EXTENSION = '.part';
/** Most numbered names tried before giving up (a folder full of `title (n).mp4`). */
const MAX_NAME_ATTEMPTS = 10_000;
/** Waits before retrying a rename refused because a file is in use (Windows: a scanner, an indexer). */
const RENAME_RETRY_DELAYS_MS = [50, 100, 200, 400, 800, 1000, 1000];

/** A file that goes beside the video under its name: its extension, and where it is until then. */
export interface BesideFile {
  readonly extension: string;
  readonly file: string;
}

/** `name`, then `name (2)`, `name (3)`, … */
function candidate(name: string, attempt: number): string {
  return attempt === 1 ? name : `${name} (${attempt})`;
}

async function exists(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function anyExists(folder: string, base: string, extensions: readonly string[]) {
  for (const extension of extensions) {
    if (await exists(path.join(folder, base + extension))) return true;
  }
  return false;
}

function isAlreadyThere(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'EEXIST';
}

/**
 * Creates the `.part` file of the first free numbered name at or after `firstAttempt`; resolves to
 * that name (without extension) and its attempt. A name is free when its video, the video's
 * `.part` and the files of `beside` (extensions) do not exist.
 */
async function reserve(
  folder: string,
  name: string,
  firstAttempt: number,
  beside: readonly string[],
): Promise<{ base: string; attempt: number }> {
  for (let attempt = firstAttempt; attempt < firstAttempt + MAX_NAME_ATTEMPTS; attempt++) {
    const base = candidate(name, attempt);
    const video = path.join(folder, base + VIDEO_EXTENSION);
    if (await anyExists(folder, base, [VIDEO_EXTENSION, ...beside])) continue;
    try {
      const handle = await open(video + PART_EXTENSION, 'wx');
      await handle.close();
      return { base, attempt };
    } catch (error) {
      if (isAlreadyThere(error)) continue;
      throw error;
    }
  }
  throw new Error(`No free file name for "${name}" in ${folder}.`);
}

/** The video, `bytes` long, is complete but could not be given its name `fileName`: it is in the file `partPath`. */
export class UnnamedVideoError extends OrdError {
  readonly bytes: number;

  constructor(fileName: string, partPath: string, bytes: number, cause: unknown) {
    super(
      'WRITE_FAILED',
      `The video is complete, but it could not be renamed to "${fileName}" (another program may have it open). It is in the folder for videos as "${path.basename(partPath)}": rename it there to keep it. Until you do, removing this export from the list deletes it.`,
      cause,
    );
    this.bytes = bytes;
  }
}

export class OutputFile {
  /** The `.part` file's path, for ffmpeg to write to; the video is in it until it is finished. */
  readonly partPath: string;
  private readonly folder: string;
  private readonly name: string;
  private readonly beside: readonly string[];
  private base: string;
  private attempt: number;
  /**
   * The open `.part` file, opened on the first write. The promise is kept (not the handle) so
   * that writes made while it opens, and a close meanwhile, all share the one handle.
   */
  private opening: Promise<FileHandle> | null = null;
  /** Set once finished or aborted: no more writes. */
  private ended = false;

  private constructor(
    folder: string,
    name: string,
    beside: readonly string[],
    base: string,
    attempt: number,
  ) {
    this.folder = folder;
    this.name = name;
    this.beside = beside;
    this.base = base;
    this.attempt = attempt;
    this.partPath = this.finalPath + PART_EXTENSION;
  }

  /**
   * Reserves a unique name in `folder` (absolute; created when missing) for `name` (already a
   * valid file name, see `formatFileName`) and creates its `.part` file; `beside` are the extensions
   * of the files that go beside the video.
   */
  static async create(
    folder: string,
    name: string,
    beside: readonly string[] = [],
  ): Promise<OutputFile> {
    try {
      await mkdir(folder, { recursive: true });
      const { base, attempt } = await reserve(folder, name, 1, beside);
      return new OutputFile(folder, name, beside, base, attempt);
    } catch (error) {
      const place = 'The folder for videos';
      throw filesystemFailure(error, 'the video was not made', 'write', { place }) ?? error;
    }
  }

  /** The final file name (no folder), e.g. `title (2).mp4`. */
  get fileName(): string {
    return this.base + VIDEO_EXTENSION;
  }

  /** The final file's path (where `finish` puts the video). */
  get finalPath(): string {
    return path.join(this.folder, this.fileName);
  }

  /** Writes `data` at byte `position` (the muxer may go back to patch sizes). */
  async writeAt(position: number, data: Uint8Array): Promise<void> {
    if (this.ended) throw new Error('The output file is closed.');
    // Opened on the first write only: an ffmpeg export never writes here, ffmpeg does.
    this.opening ??= open(this.partPath, 'r+');
    const handle = await this.opening;
    // Finished or aborted while it opened: the handle is closed by then.
    if (this.ended) throw new Error('The output file is closed.');
    let written = 0;
    while (written < data.length) {
      const result = await handle.write(data, written, data.length - written, position + written);
      written += result.bytesWritten;
    }
  }

  /**
   * Empties the `.part` file, so that the video is written again from the start. Nothing is
   * written after this that was meant for the file as it was.
   */
  async restart(): Promise<void> {
    if (this.ended) throw new Error('The output file is closed.');
    // Not opened yet: nothing was written.
    const opening = this.opening;
    if (opening !== null) await (await opening).truncate(0);
  }

  /**
   * Closes the file and renames it to its final name; resolves to its size in bytes. Rejects with
   * an {@link UnnamedVideoError} when only the renaming failed.
   */
  async finish(): Promise<number> {
    if (this.ended) throw new Error('The output file is closed.');
    this.ended = true;
    await this.closeHandle();
    const { size } = await stat(this.partPath);
    try {
      await this.rename();
    } catch (error) {
      throw new UnnamedVideoError(this.fileName, this.partPath, size, error);
    }
    return size;
  }

  private async rename(): Promise<void> {
    // A file of the final name may have appeared while the video was written (the user's own,
    // or another program's): never overwrite it, take the next free name instead.
    while (await anyExists(this.folder, this.base, [VIDEO_EXTENSION, ...this.beside])) {
      const next = await reserve(this.folder, this.name, this.attempt + 1, this.beside);
      this.base = next.base;
      this.attempt = next.attempt;
      // Only the name was wanted; the video is the `.part` written so far.
      await rm(this.finalPath + PART_EXTENSION, { force: true });
    }
    await retryWhileLocked(() => rename(this.partPath, this.finalPath), {
      delaysMs: RENAME_RETRY_DELAYS_MS,
      isLocked: (error) => isLockError(error),
    });
  }

  /** Copies `files` beside the finished video, all or none. */
  async putBeside(files: readonly BesideFile[]): Promise<void> {
    const made: string[] = [];
    try {
      for (const { extension, file } of files) {
        const target = path.join(this.folder, this.base + extension);
        await copyFile(file, target, constants.COPYFILE_EXCL);
        made.push(target);
      }
    } catch (error) {
      for (const target of made) await rm(target, { force: true }).catch(() => {});
      throw error;
    }
  }

  /** Closes and deletes the `.part` file; safe to call more than once. */
  async abort(): Promise<void> {
    this.ended = true;
    await this.closeHandle();
    await rm(this.partPath, { force: true });
  }

  private async closeHandle(): Promise<void> {
    const opening = this.opening;
    this.opening = null;
    if (!opening) return;
    // A file that could not be opened needs no closing; that write already failed.
    const handle = await opening.catch(() => null);
    await handle?.close();
  }
}
