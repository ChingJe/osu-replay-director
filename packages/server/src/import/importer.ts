import { existsSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { copyFile, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ImportChange, ImportKind } from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { OrdError } from '../errors.ts';
import { sanitizeId } from '../ids.ts';
import { scanSkin } from '../model/skins.ts';
import type { SkinLibrary } from '../model/skins.ts';
import { describeReplay, replayFileName, replayIdOf } from '../model/replays.ts';
import type { ReplayLibrary } from '../model/replays.ts';
import { buildFileIndex } from '../model/file-index.ts';
import { isOwnFile, scanBeatmapSet, writeMeta } from '../model/songs.ts';
import type { SongLibrary } from '../model/songs.ts';
import { compareArchiveToFolder } from './archive-match.ts';
import type { MissingFile } from './archive-match.ts';
import { NOT_IMPORTED, NO_VIDEOS, extractArchive } from './extract.ts';
import type { KeptVideos } from './extract.ts';
import { extractVideos, findBeatmapVideos, keptVideos } from './beatmap-videos.ts';
import type { BeatmapVideos } from './beatmap-videos.ts';
import type { ImportLimits } from '../model/limits.ts';
import { moveWithRetry } from './move.ts';
import { parseReplay, readReplayFile, replayTooLarge } from '../model/replay-file.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { hashFile } from '../fs/file-hash.ts';
import { isLockError } from '../fs/file-locks.ts';
import { sameFiles } from './same-files.ts';
import { nameVariants, newWorkDir, parkedPath, removeWorkDir } from './scratch.ts';
import type { LibraryDirName } from './scratch.ts';

const KIND_BY_EXTENSION: Readonly<Record<string, ImportKind>> = {
  '.osz': 'beatmapset',
  '.osk': 'skin',
  '.osr': 'replay',
};

/** The archive kinds: imported by extracting them into a folder named after the file. */
type ArchiveKind = Exclude<ImportKind, 'replay'>;

export interface ImportTarget {
  kind: ArchiveKind;
  id: string;
}

/** The last segment of a path; both `/` and `\` count as separators, so Windows paths work everywhere. */
function baseNameOf(filePath: string): string {
  return filePath.replaceAll('\\', '/').split('/').pop() ?? '';
}

/** What a file is, from its extension. Throws when it is not one the library imports. */
function importKindOf(fileName: string): ImportKind {
  const kind = KIND_BY_EXTENSION[path.extname(baseNameOf(fileName)).toLowerCase()];
  if (!kind) {
    throw new OrdError(
      'UNSUPPORTED_TYPE',
      'Only .osz (beatmap set), .osk (skin) and .osr (replay) files can be imported.',
    );
  }
  return kind;
}

/**
 * Decides what an archive is and which id it gets, from its name alone.
 * Throws when the file is not an `.osz`/`.osk` archive or no usable id remains.
 */
export function resolveImportTarget(fileName: string): ImportTarget {
  const kind = importKindOf(fileName);
  if (kind === 'replay') {
    throw new OrdError('UNSUPPORTED_TYPE', 'A replay is not an archive.');
  }
  const baseName = baseNameOf(fileName);
  const extension = path.extname(baseName);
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

type ScannedSet = NonNullable<Awaited<ReturnType<typeof scanBeatmapSet>>>;

/** The set extracted to `rootDir`. Throws when it has nothing to play. */
async function scanExtracted(rootDir: string): Promise<ScannedSet> {
  const scanned = await scanBeatmapSet(rootDir);
  if (scanned) return scanned;
  throw new OrdError(
    'NO_STANDARD_DIFFICULTY',
    'The beatmap set contains no osu!standard difficulty.',
  );
}

/** Characters of the artist and title in {@link ownSetId}: with a suffix, any fit into an id. */
const MAX_SET_NAME = 60;

/** The id to try in turn `attempt` for the set `meta` whose archive has the hash `sha256`. */
function ownSetId(meta: ScannedSet['meta'], sha256: string, attempt: number): string {
  const named = [meta.artist, meta.title].filter((part) => part.trim() !== '').join(' - ');
  const short = [...(sanitizeId(named) ?? 'beatmap set')].slice(0, MAX_SET_NAME).join('');
  const suffix = ['', ` (${sha256.slice(0, 8)})`][attempt] ?? ` (${sha256.slice(0, 8)}) ${attempt}`;
  return sanitizeId(`${short}${suffix}`)!;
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
    throw filesystemFailure(err, NOT_IMPORTED, 'read') ?? err;
  }
  if (!info.isFile()) throw new OrdError('BAD_REQUEST', 'Only files can be imported, not folders.');
}

export interface ImporterOptions {
  paths: DataPaths;
  limits: ImportLimits;
  songs: SongLibrary;
  skins: SkinLibrary;
  replays: ReplayLibrary;
  /** Told about problems that do not fail an import. */
  warn(message: string, error: unknown): void;
}

/** What a single import is asked to do beyond the defaults. */
export interface ImportOptions {
  /**
   * Keep the videos the beatmaps of a `.osz` name (they are left out otherwise). Importing a set
   * the library already holds adds the videos it lacks and changes nothing else.
   */
  videos?: boolean;
  /**
   * Name a `.osz` after the artist and title in it, not after its file, and never replace a
   * stored set: when another one has that name, it gets the start of the file's hash too.
   */
  ownName?: boolean;
}

export interface ImportOutcome {
  type: ImportKind;
  id: string;
  change: ImportChange;
}

/** `error`, or what it means for the user when the drive is full or refuses the files. */
function importFailure(error: unknown): unknown {
  return filesystemFailure(error, NOT_IMPORTED, 'both') ?? error;
}

/**
 * Runs the import flow: extract the archive into a scratch folder, validate it
 * there, then swap it into its final location. Nothing reaches `songs/` or
 * `skins/` unless extraction and validation succeeded, and the scratch folder
 * is always removed. The archive itself is only read, never changed.
 *
 * Importing a file whose name maps to an existing id replaces that entry
 * completely (unless `ImportOptions.ownName` is asked for). Ids are compared case-insensitively, as on Windows:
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

  /**
   * Imports one `.osz`, `.osk` or `.osr` file. Rejects with an
   * {@link OrdError} for problems with the file.
   */
  async importFile(filePath: string, options: ImportOptions = {}): Promise<ImportOutcome> {
    const target: ImportTarget | 'replay' =
      importKindOf(filePath) === 'replay' ? 'replay' : resolveImportTarget(filePath);
    await checkSourceFile(filePath);
    return this.enqueue(async () => {
      const workDir = newWorkDir(this.options.paths);
      let keepWorkDir = false;
      try {
        await mkdir(workDir, { recursive: true });
        if (target === 'replay') {
          const { limits } = this.options;
          const bytes = await readReplayFile(filePath, limits.maxReplayBytes);
          return await this.installReplay(bytes, baseNameOf(filePath), workDir);
        }
        return await this.install(target, filePath, workDir, options);
      } catch (error) {
        // Replaced data that could not be put back is still parked in the
        // work folder; keep it so that the next start restores it.
        if (error instanceof RestoreFailedError) keepWorkDir = true;
        throw importFailure(error);
      } finally {
        if (!keepWorkDir) await removeWorkDir(workDir, this.options.warn);
      }
    });
  }

  /**
   * The videos the beatmaps of the `.osz` file `filePath` name (see {@link findBeatmapVideos}),
   * or null when it is no `.osz` or cannot be read: nothing is extracted, and the problem is
   * left for the import to report.
   */
  async beatmapVideos(filePath: string): Promise<BeatmapVideos | null> {
    try {
      if (importKindOf(filePath) !== 'beatmapset') return null;
      await checkSourceFile(filePath);
    } catch {
      return null;
    }
    return findBeatmapVideos(filePath);
  }

  /**
   * Imports a replay that is not a file of its own (one downloaded from the osu! website), as
   * {@link importFile} would import the same bytes from `fileName`. `apiScoreId` marks it as
   * the download of that score (`ReplayInfo.apiScoreId`).
   */
  async importReplayBytes(
    bytes: Uint8Array,
    fileName: string,
    apiScoreId?: number,
  ): Promise<ImportOutcome> {
    const { limits } = this.options;
    if (bytes.length > limits.maxReplayBytes) throw replayTooLarge(limits.maxReplayBytes);
    return this.enqueue(async () => {
      const workDir = newWorkDir(this.options.paths);
      try {
        await mkdir(workDir, { recursive: true });
        return await this.installReplay(bytes, fileName, workDir, apiScoreId);
      } catch (error) {
        throw importFailure(error);
      } finally {
        await removeWorkDir(workDir, this.options.warn);
      }
    });
  }

  /**
   * Runs `task` after the imports queued so far, and before any queued later: for other changes
   * of the library (deleting items) that must not run while an import does.
   */
  exclusive<T>(task: () => Promise<T>): Promise<T> {
    return this.enqueue(task);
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
    { videos = false, ownName = false }: ImportOptions,
  ): Promise<ImportOutcome> {
    const { limits, songs, skins } = this.options;
    if (ownName && target.kind === 'beatmapset') {
      return this.installBeside(archivePath, workDir, videos);
    }
    // The videos the beatmaps name are not kept unless asked for, but one that is stored is not
    // a difference either: importing the set again without videos does not remove it.
    const stored = await this.isListed(target);
    // Without videos asked for, a set that is not stored has nothing to compare or carry over.
    const named =
      target.kind === 'beatmapset' && (videos || stored)
        ? keptVideos(await findBeatmapVideos(archivePath))
        : NO_VIDEOS;
    const lacking = stored ? await this.lackedFiles(target, archivePath, named) : null;
    if (lacking !== null) {
      // A storyboard an earlier import left out is added whether or not videos are asked for.
      const adding = videos ? lacking : lacking.filter((file) => file.kind !== 'video');
      if (adding.length === 0) return { type: target.kind, id: target.id, change: 'unchanged' };
      await this.addFiles(target.id, archivePath, adding, workDir);
      return { type: target.kind, id: target.id, change: 'updated' };
    }
    const kept = videos ? named : NO_VIDEOS;
    const contentDir = path.join(workDir, 'content');
    await mkdir(contentDir);
    await extractArchive(archivePath, contentDir, limits, kept);
    // Skipped files were never written, so they do not count as top-level files here.
    const rootDir = await unwrapSingleFolder(contentDir);

    if (target.kind === 'beatmapset') {
      // Replacing a stored set does not take its video away when not asked for videos: the ones
      // the new archive's beatmaps still name are carried over.
      if (!videos) await this.carryOverVideos(target.id, named, contentDir, rootDir);
      const scanned = await scanExtracted(rootDir);
      const change = await this.changeOf(rootDir, 'songs', target.id, isOwnFile);
      await this.storeSet(target.id, rootDir, scanned, workDir);
      return { type: target.kind, id: target.id, change };
    }
    const manifest = await scanSkin(rootDir, target.id, (message) =>
      this.options.warn(message, undefined),
    );
    const change = await this.changeOf(rootDir, 'skins', target.id);
    await this.swapIn(rootDir, 'skins', target.id, workDir);
    skins.set(target.id, manifest);
    return { type: target.kind, id: target.id, change };
  }

  /** Imports the set `archivePath` under a name of its own (see `ImportOptions.ownName`). */
  private async installBeside(
    archivePath: string,
    workDir: string,
    videos: boolean,
  ): Promise<ImportOutcome> {
    const contentDir = path.join(workDir, 'content');
    await mkdir(contentDir);
    const kept = videos ? keptVideos(await findBeatmapVideos(archivePath)) : NO_VIDEOS;
    await extractArchive(archivePath, contentDir, this.options.limits, kept);
    const rootDir = await unwrapSingleFolder(contentDir);
    const scanned = await scanExtracted(rootDir);
    const { sha256 } = await hashFile(archivePath);
    for (let attempt = 0; ; attempt++) {
      const id = ownSetId(scanned.meta, sha256, attempt);
      const change = await this.changeOf(rootDir, 'songs', id, isOwnFile);
      const stored = await this.isListed({ kind: 'beatmapset', id });
      if (change === 'unchanged' && stored) return { type: 'beatmapset', id, change };
      if (change !== 'added') continue;
      await this.storeSet(id, rootDir, scanned, workDir);
      return { type: 'beatmapset', id, change };
    }
  }

  /** Puts the extracted set in `rootDir` into the library as `id`, added now. */
  private async storeSet(
    id: string,
    rootDir: string,
    scanned: ScannedSet,
    workDir: string,
  ): Promise<void> {
    scanned.meta.dateAdded = Date.now();
    await writeMeta(rootDir, scanned.meta);
    await this.swapIn(rootDir, 'songs', id, workDir);
    this.options.songs.set(id, scanned);
  }

  /**
   * Whether the library already holds what `archivePath` contains under the id of `target`,
   * spelt the same: importing it again would change nothing, so it is left as it is instead of
   * being extracted and swapped in (slow for a large skin). The stored set keeps the date it was
   * added. The answer is null when it does not; otherwise the files the stored copy lacks that
   * can be added alone: the videos of `kept`, and for a beatmap set the storyboard an earlier
   * import left out (none when it has them all).
   */
  private async lackedFiles(
    target: ImportTarget,
    archivePath: string,
    kept: KeptVideos,
  ): Promise<MissingFile[] | null> {
    const { limits, paths } = this.options;
    const library: LibraryDirName = target.kind === 'beatmapset' ? 'songs' : 'skins';
    if (!(await this.isListed(target))) return null;
    const variants = await nameVariants(paths[library], target.id);
    if (variants.length !== 1 || variants[0] !== target.id) return null;
    return compareArchiveToFolder(
      archivePath,
      path.join(paths[library], target.id),
      limits,
      target.kind === 'beatmapset' ? isOwnFile : undefined,
      kept,
      target.kind === 'beatmapset',
    );
  }

  /** Whether the library lists an item under exactly the id of `target`. */
  private async isListed(target: ImportTarget): Promise<boolean> {
    const { songs, skins } = this.options;
    return target.kind === 'beatmapset'
      ? songs.get(target.id) !== undefined && songs.get(target.id)?.id === target.id
      : skins.manifest(target.id) !== undefined;
  }

  /**
   * Copies the stored set's files that are among the videos `named` (archive paths) into the
   * extracted set at `rootDir`, so that replacing the set keeps them. `contentDir` is where the
   * archive was extracted: `rootDir` is it or the one folder in it.
   */
  private async carryOverVideos(
    id: string,
    named: KeptVideos,
    contentDir: string,
    rootDir: string,
  ): Promise<void> {
    if (named.size === 0) return;
    const { paths } = this.options;
    const [variant] = await nameVariants(paths.songs, id);
    if (variant === undefined) return;
    const strip = rootDir === contentDir ? 0 : 1;
    for (const archived of named) {
      const relative = archived.split('/').slice(strip);
      const from = path.join(paths.songs, variant, ...relative);
      const to = path.join(rootDir, ...relative);
      if (!existsSync(from)) continue;
      await mkdir(path.dirname(to), { recursive: true });
      await copyFile(from, to);
    }
  }

  /**
   * Puts the files `lacking` from the archive (videos, a storyboard) into the stored set `id`, and
   * nothing else: each is written in the work folder first, so a failure leaves no half-written
   * file in the set. The set keeps its other files and the date it was added.
   */
  private async addFiles(
    id: string,
    archivePath: string,
    lacking: readonly MissingFile[],
    workDir: string,
  ): Promise<void> {
    const { limits, paths, songs } = this.options;
    const folder = path.join(paths.songs, id);
    const staged = lacking.map(({ archivePath: from, folderPath }, index) => ({
      from,
      staged: path.join(workDir, 'missing', String(index)),
      target: path.join(folder, ...folderPath.split('/')),
    }));
    await extractVideos(
      archivePath,
      new Map(staged.map(({ from, staged: file }) => [from, file])),
      limits.maxExtractedBytes,
    );
    try {
      for (const { staged: file, target } of staged) {
        await mkdir(path.dirname(target), { recursive: true });
        await moveWithRetry(file, target);
      }
    } finally {
      // Some may be in place even when a later one failed: list what is there.
      const stored = songs.get(id);
      if (stored) {
        songs.set(id, { ...stored.value, files: await buildFileIndex(folder, isOwnFile) });
      }
    }
  }

  /**
   * What putting `contentDir` in place of the library's entry `id` changes: nothing when the
   * entry has the same files (`ignore` names the library's own, which are left out), which
   * is replaced all the same. An entry spelt in another case is updated (renamed).
   */
  private async changeOf(
    contentDir: string,
    library: LibraryDirName,
    id: string,
    ignore?: (relativePath: string) => boolean,
  ): Promise<ImportChange> {
    const libraryDir = this.options.paths[library];
    const variants = await nameVariants(libraryDir, id);
    if (variants.length === 0) return 'added';
    let same = false;
    if (variants.length === 1 && variants[0] === id) {
      try {
        same = await sameFiles(contentDir, path.join(libraryDir, id), ignore);
      } catch (error) {
        // A file of the stored set that another program holds open (a playing beatmap) cannot be
        // compared; the change of a different archive is refused the same way.
        if (!isLockError(error)) throw error;
        throw new OrdError(
          'IN_USE',
          'The files are in use by another program. Close it and try again.',
          error,
        );
      }
    }
    return same ? 'unchanged' : 'updated';
  }

  /**
   * Validates a replay by parsing it, copies it into the work folder and
   * moves the copy into the replays folder under the id of its contents
   * (replacing an identical earlier copy), then lists it. A replay listed as
   * a download keeps that mark when the same file is imported again.
   */
  private async installReplay(
    bytes: Uint8Array,
    fileName: string,
    workDir: string,
    apiScoreId?: number,
  ): Promise<ImportOutcome> {
    const { paths, replays } = this.options;
    const replay = parseReplay(bytes);
    const id = replayIdOf(bytes);
    const copy = path.join(workDir, replayFileName(id));
    const stored = path.join(paths.replays, replayFileName(id));
    // The id is that of the contents: a replay stored under it is the same replay.
    const change: ImportChange = existsSync(stored) ? 'unchanged' : 'added';
    await writeFile(copy, bytes);
    await mkdir(paths.replays, { recursive: true });
    await moveWithRetry(copy, stored);
    const description = describeReplay(replay, fileName);
    const scoreId = apiScoreId ?? replays.get(id)?.apiScoreId;
    if (scoreId !== undefined) description.apiScoreId = scoreId;
    try {
      await replays.add(id, description);
    } catch (error) {
      this.options.warn(
        'The replay index could not be saved; it is rebuilt on the next start.',
        error,
      );
    }
    return { type: 'replay', id, change };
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
