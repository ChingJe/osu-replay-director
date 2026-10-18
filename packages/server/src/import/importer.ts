import type { Stats } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ImportKind } from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { sanitizeId } from '../ids.ts';
import { scanSkin } from '../library/skins.ts';
import type { SkinLibrary } from '../library/skins.ts';
import { scanBeatmapSet, writeMeta } from '../library/songs.ts';
import type { SongLibrary } from '../library/songs.ts';
import { extractArchive } from './extract.ts';
import type { ImportLimits } from './limits.ts';
import { moveWithRetry } from './move.ts';
import { nameVariants, newWorkDir, parkedPath } from './scratch.ts';
import type { LibraryDirName } from './scratch.ts';

const KIND_BY_EXTENSION: Readonly<Record<string, ImportKind>> = {
  '.osz': 'beatmapset',
  '.osk': 'skin',
};

export interface ImportTarget {
  kind: ImportKind;
  id: string;
}

/**
 * Decides what a file is and which id it gets, from its name alone. Both `/`
 * and `\` count as separators, so Windows paths work on every platform.
 * Throws when the extension is not `.osz`/`.osk` or no usable id remains.
 */
export function resolveImportTarget(fileName: string): ImportTarget {
  const baseName = fileName.replaceAll('\\', '/').split('/').pop() ?? '';
  const extension = path.extname(baseName).toLowerCase();
  const kind = KIND_BY_EXTENSION[extension];
  if (!kind) {
    throw new OrdError(
      'UNSUPPORTED_TYPE',
      'Only .osz (beatmap set) and .osk (skin) files can be imported.',
    );
  }
  const id = sanitizeId(baseName.slice(0, baseName.length - extension.length));
  if (id === null) {
    throw new OrdError(
      'INVALID_NAME',
      'The file name has no characters that can be used as a library name.',
    );
  }
  return { kind, id };
}

/**
 * If everything in `dir` is wrapped in one folder (no files at the top level
 * and exactly one directory), returns that folder; otherwise returns `dir`.
 * Only one level is unwrapped.
 */
async function unwrapSingleFolder(dir: string): Promise<string> {
  const entries = await readdir(dir, { withFileTypes: true });
  const only = entries[0];
  return entries.length === 1 && only?.isDirectory() ? path.join(dir, only.name) : dir;
}

/**
 * True for an absolute path that is not a network or device path. On Windows
 * only drive-letter paths (`C:\\...`) qualify: UNC paths (`\\\\host\\share`)
 * would make the machine contact another host and offer it the user's
 * credentials, and `\\\\?\\` / `\\\\.\\` paths reach devices and bypass path
 * normalisation. Paths come from the renderer, which is not trusted.
 */
export function isImportablePath(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform === 'win32') return /^[a-zA-Z]:[\\/]/.test(filePath);
  return path.posix.isAbsolute(filePath);
}

/**
 * Checks that `filePath` names an existing regular file. The messages never
 * contain the path; the caller already knows it.
 */
async function checkSourceFile(filePath: string): Promise<void> {
  if (!isImportablePath(filePath)) {
    throw new OrdError('BAD_REQUEST', 'Only absolute paths of local files can be imported.');
  }
  let info: Stats;
  try {
    info = await stat(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR')
      throw new OrdError('NOT_FOUND', 'The file does not exist.', err);
    if (code === 'EACCES' || code === 'EPERM') {
      throw new OrdError('BAD_REQUEST', 'The file cannot be read (permission denied).', err);
    }
    throw err;
  }
  if (!info.isFile()) throw new OrdError('BAD_REQUEST', 'Only files can be imported, not folders.');
}

export interface ImporterOptions {
  paths: DataPaths;
  limits: ImportLimits;
  songs: SongLibrary;
  skins: SkinLibrary;
}

export interface ImportOutcome {
  type: ImportKind;
  id: string;
}

/**
 * Runs the import flow: extract the archive into a scratch folder, validate it
 * there, then swap it into its final location. Nothing reaches `songs/` or
 * `skins/` unless extraction and validation succeeded, and the scratch folder
 * is always removed. The archive itself is only read, never changed.
 *
 * Importing a file whose name maps to an existing id replaces that entry
 * completely. Ids are compared case-insensitively, as on Windows and macOS:
 * importing `song.osz` after `Song.osz` replaces the set, which from then on
 * has the id `song`. Imports run one at a time, so concurrent imports of the same id
 * leave exactly one of them in place, whole. See `swapIn` for the crash window.
 */
export class Importer {
  private readonly options: ImporterOptions;
  /** Tail of the queue that serialises imports. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: ImporterOptions) {
    this.options = options;
  }

  /** Imports one `.osz` or `.osk` file. Rejects with an {@link OrdError} for problems with the file. */
  async importFile(filePath: string): Promise<ImportOutcome> {
    const target = resolveImportTarget(filePath);
    await checkSourceFile(filePath);
    return this.enqueue(async () => {
      const workDir = newWorkDir(this.options.paths);
      let keepWorkDir = false;
      try {
        await mkdir(workDir, { recursive: true });
        return await this.install(target, filePath, workDir);
      } catch (error) {
        // Replaced data that could not be put back is still parked in the
        // work folder; keep it so that the next start restores it.
        if (error instanceof RestoreFailedError) keepWorkDir = true;
        throw error;
      } finally {
        if (!keepWorkDir) await rm(workDir, { recursive: true, force: true });
      }
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async install(
    target: ImportTarget,
    archivePath: string,
    workDir: string,
  ): Promise<ImportOutcome> {
    const { limits, songs, skins } = this.options;
    const contentDir = path.join(workDir, 'content');
    await mkdir(contentDir);
    await extractArchive(archivePath, contentDir, limits);
    // Skipped files were never written, so they do not count as top-level files here.
    const rootDir = await unwrapSingleFolder(contentDir);

    if (target.kind === 'beatmapset') {
      const scanned = await scanBeatmapSet(rootDir);
      if (!scanned) {
        throw new OrdError(
          'NO_STANDARD_DIFFICULTY',
          'The beatmap set contains no osu!standard difficulty.',
        );
      }
      await writeMeta(rootDir, scanned.meta);
      await this.swapIn(rootDir, 'songs', target.id, workDir);
      songs.set(target.id, scanned);
    } else {
      const manifest = await scanSkin(rootDir, target.id);
      await this.swapIn(rootDir, 'skins', target.id, workDir);
      skins.set(target.id, manifest);
    }
    return { type: target.kind, id: target.id };
  }

  /**
   * Moves `contentDir` to its final place, replacing whatever was there under
   * the same id in any spelling of its case. The old data is first parked
   * inside `workDir` (removed by the caller) and put back if the second move
   * fails.
   *
   * The moves are not atomic as a group: a crash in between leaves no final
   * folder, only the parked copy. The next start moves that copy back (see
   * `recoverScratch`), so the old data survives; the new import is lost and
   * has to be repeated.
   */
  private async swapIn(
    contentDir: string,
    library: LibraryDirName,
    id: string,
    workDir: string,
  ): Promise<void> {
    const libraryDir = this.options.paths[library];
    await mkdir(path.dirname(parkedPath(workDir, library, id)), { recursive: true });
    const parked: string[] = [];
    const restore = async (): Promise<void> => {
      for (const name of parked.reverse()) {
        await moveWithRetry(parkedPath(workDir, library, name), path.join(libraryDir, name));
      }
    };
    try {
      for (const name of await nameVariants(libraryDir, id)) {
        await moveWithRetry(path.join(libraryDir, name), parkedPath(workDir, library, name));
        parked.push(name);
      }
      await moveWithRetry(contentDir, path.join(libraryDir, id));
    } catch (error) {
      try {
        await restore();
      } catch (restoreError) {
        throw new RestoreFailedError(error, restoreError);
      }
      throw error;
    }
  }
}

/**
 * Thrown by `swapIn` when an import failed and the data it had parked could
 * not be moved back either; reported as an internal error. `cause` is the
 * import's own error.
 */
class RestoreFailedError extends Error {
  readonly restoreError: unknown;

  constructor(cause: unknown, restoreError: unknown) {
    super('An import failed and the data it replaced could not be put back yet.', { cause });
    this.name = 'RestoreFailedError';
    this.restoreError = restoreError;
  }
}
