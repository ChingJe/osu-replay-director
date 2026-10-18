import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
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

/** Name of the folder, inside an import's scratch folder, where replaced data is parked. */
const PARKED_DIR = 'previous';

type LibraryDirName = 'songs' | 'skins';

/**
 * Puts back data that an interrupted import had parked but not yet replaced.
 * Must run at startup before the scratch folder is wiped.
 */
export async function restoreParkedData(paths: DataPaths): Promise<void> {
  if (!existsSync(paths.tmp)) return;
  for (const workDir of await readdir(paths.tmp)) {
    for (const library of ['songs', 'skins'] satisfies LibraryDirName[]) {
      const parkedLibrary = path.join(paths.tmp, workDir, PARKED_DIR, library);
      if (!existsSync(parkedLibrary)) continue;
      for (const id of await readdir(parkedLibrary)) {
        const finalDir = path.join(paths[library], id);
        if (existsSync(finalDir)) continue;
        await mkdir(paths[library], { recursive: true });
        await rename(path.join(parkedLibrary, id), finalDir);
      }
    }
  }
}

/**
 * Checks that `filePath` names an existing regular file. The messages never
 * contain the path; the caller already knows it.
 */
async function checkSourceFile(filePath: string): Promise<void> {
  if (!path.isAbsolute(filePath)) {
    throw new OrdError('BAD_REQUEST', 'Only absolute file paths can be imported.');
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
 * completely. Imports run one at a time, so concurrent imports of the same id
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
      const workDir = path.join(this.options.paths.tmp, randomUUID());
      try {
        await mkdir(workDir, { recursive: true });
        return await this.install(target, filePath, workDir);
      } finally {
        await rm(workDir, { recursive: true, force: true });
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
   * Moves `contentDir` to its final place, replacing whatever was there. The
   * old data is first parked inside `workDir` (removed by the caller) and put
   * back if the second move fails.
   *
   * The two renames are not atomic as a pair: a crash between them leaves no
   * final folder, only the parked copy. {@link restoreParkedData} moves that
   * copy back on the next startup, so the old data survives; the new import
   * is lost and has to be repeated.
   */
  private async swapIn(
    contentDir: string,
    library: LibraryDirName,
    id: string,
    workDir: string,
  ): Promise<void> {
    const finalDir = path.join(this.options.paths[library], id);
    const parkedDir = path.join(workDir, PARKED_DIR, library, id);
    await mkdir(path.dirname(parkedDir), { recursive: true });
    let parked = false;
    try {
      await rename(finalDir, parkedDir);
      parked = true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    try {
      await rename(contentDir, finalDir);
    } catch (err) {
      if (parked) await rename(parkedDir, finalDir);
      throw err;
    }
  }
}
