/**
 * The library's asset folder as the application uses it: the files of the elements the user adds
 * (pictures now, videos later), each kept once as `<sha256>.<ext>` (see `asset-files.ts`), with
 * the name each had when it was added (`names.json`, only for showing; a file without a name
 * there is shown by its hash).
 *
 * A file is added only once it passed the checks (`image-check.ts` for a picture, `video-check.ts`
 * for a video, `audio-check.ts` for a sound): a picture is read whole (within the limit of its
 * kind, never more), checked, hashed and written under a temporary name that then takes its
 * place; a video or sound is copied to a temporary file, checked there and renamed, so that the folder never holds a file cut short. A file is removed only when nothing
 * uses it: no file the caller keeps (the page's projects), no layout preset and no job of the
 * export queue (see {@link AssetLibraryOptions.inUse}), and only when it was not added or used
 * in the last minutes: what is about to refer to it (a layout preset being saved, an import the page
 * applies, a command line export) is not counted yet. Adding files and removing them run one
 * at a time ({@link AssetLibrary.exclusive}), so that a removal never sees a file half added.
 * Temporary files left behind by a crash are removed a day later.
 */

import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  ASSET_TYPES,
  AUDIO_TYPES,
  IMAGE_LIMITS,
  SHA256_HEX,
  SOUND_TYPES,
  VIDEO_TYPES,
  assetEntryName,
  assetTypeOfBytes,
  probeImage,
  stripControlCharacters,
} from '@ord/core';
import type { AssetInfo, AssetType, LayoutPresetAsset } from '@ord/core';
import { atomicTemporaryTarget, writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { isTrashLock } from '../fs/file-locks.ts';
import { hashFile } from '../fs/file-hash.ts';
import type { TrashItem } from '../fs/trash.ts';
import { AssetFiles, TEMPORARY_PREFIX } from './asset-files.ts';
import type { AssetImport } from './asset-files.ts';
import { checkAudioFile } from './audio-check.ts';
import { checkImage } from './image-check.ts';
import { checkMediaFile, inProcessChecks } from './media-check.ts';
import type { MediaChecks } from './media-check.ts';

const isVideoType = (type: AssetType): boolean => (VIDEO_TYPES as readonly string[]).includes(type);
const isAudioType = (type: AssetType): boolean => (AUDIO_TYPES as readonly string[]).includes(type);
/** The kinds of file read a part at a time by their tracks: movies and M4A sound. */
const isMediaType = (type: AssetType): boolean => isVideoType(type) || type === 'm4a';

/**
 * The kinds of file the first bytes of a movie or sound file may stand for: an MP4, MOV or M4A
 * starts as an MP4 does, a WebM or Matroska file as a WebM does.
 */
const FAMILY: Readonly<Partial<Record<AssetType, readonly AssetType[]>>> = {
  mp4: ['mp4', 'mov', 'm4a'],
  webm: ['webm', 'mkv'],
};

/** The file of names in the asset folder. */
const NAMES_FILE = 'names.json';
/** Longest name kept, characters. */
const MAX_NAME = 255;
/** How long after it was added or last used a file is kept even when nothing refers to it, ms. */
const GRACE_MS = 10 * 60 * 1000;
/** How old a temporary file must be to be taken as one a crash left behind, ms. */
const STALE_TEMPORARY_MS = 24 * 60 * 60 * 1000;

/** The kind of file each extension of the folder is. */
const TYPE_OF_EXTENSION: ReadonlyMap<string, AssetType> = new Map(
  ASSET_TYPES.map((type) => [path.posix.extname(assetEntryName({ sha256: 'x', type })), type]),
);

/** The hash and kind of a file of the folder by its name; null for any other file. */
function assetOfName(name: string): { sha256: string; type: AssetType } | null {
  const extension = path.extname(name);
  const sha256 = name.slice(0, -extension.length);
  const type = TYPE_OF_EXTENSION.get(extension);
  return type !== undefined && SHA256_HEX.test(sha256) ? { sha256, type } : null;
}

/** `name` as kept: its base name, without control characters, at most 255 characters. */
function keptName(name: string): string {
  const plain = stripControlCharacters(path.basename(name.replaceAll('\\', '/')), {
    keepC1: true,
  });
  return [...plain].slice(0, MAX_NAME).join('') || 'file';
}

/** What watches and can stop the adding of a file that takes a while (a copy of a recording of hours). */
export interface AddOptions {
  /** Aborted to cancel: the file is not added and what was written is removed (CANCELLED). */
  signal?: AbortSignal;
  /** Called as the file is copied (`ratio` from 0 to 1) and when its structure is read and indexed (`ratio` null). */
  progress?: (stage: 'copying' | 'indexing', ratio: number | null) => void;
}

export interface AssetLibraryOptions {
  /** The asset folder (the library's, which can move). */
  folder(): string;
  /**
   * The hashes of the files the library's layout presets and the export queue use; it throws when it
   * cannot tell (then nothing is removed).
   */
  inUse(): Promise<Iterable<string>>;
  /**
   * The hashes of the files something is reading right now (a running export): such a file is
   * not moved to the trash. None when it is not given.
   */
  reading?(): Iterable<string>;
  /** The time now, ms since 1970 (the system's by default; tests pass their own). */
  now?: () => number;
  /** What reads the movies and sounds that are added: the application's workers (in the calling thread when not given). */
  media?: MediaChecks;
}

export class AssetLibrary {
  /** The files by hash, for layout presets. */
  readonly files: AssetFiles;
  readonly #options: AssetLibraryOptions;
  /** Changes of the names file, one after another. */
  #names: Promise<unknown> = Promise.resolve();
  /** The last of the additions and removals, which run one at a time. */
  #turn: Promise<unknown> = Promise.resolve();
  /** How long each file plays, by hash: a file's content never changes under its hash. */
  readonly #lengths = new Map<string, number | null>();
  /** What reads the movies and sounds; also for what imports files (layout presets, projects). */
  readonly media: MediaChecks;

  constructor(options: AssetLibraryOptions) {
    this.#options = options;
    this.media = options.media ?? inProcessChecks;
    this.files = new AssetFiles(options.folder);
  }

  /**
   * Runs `task` once every addition or removal before it ended, and before any after it starts:
   * what adds files and then refers to them (a layout preset import, a save) runs in one task, so
   * that a removal never comes between.
   */
  exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(task);
    this.#turn = run.catch(() => undefined);
    return run;
  }

  /** Every file of the folder, by name. */
  async list(): Promise<AssetInfo[]> {
    const folder = this.#options.folder();
    let entries: string[];
    try {
      entries = await readdir(folder);
    } catch {
      return [];
    }
    const names = await this.#readNames();
    const assets: AssetInfo[] = [];
    for (const entry of entries) {
      const asset = assetOfName(entry);
      if (asset === null) continue;
      let bytes: number;
      try {
        const info = await stat(path.join(folder, entry));
        if (!info.isFile()) continue;
        bytes = info.size;
      } catch {
        continue;
      }
      assets.push({
        ...asset,
        name: names[asset.sha256] ?? entry,
        bytes,
        durationMs: await this.#lengthOf(asset),
      });
    }
    return assets.sort((a, b) => a.name.localeCompare(b.name) || a.sha256.localeCompare(b.sha256));
  }

  /**
   * Adds the picture, video or sound `file` (one of `types`) to the folder once it passed the checks; a
   * file the folder already has is kept as it was (its name too). UNSUPPORTED_TYPE when it is not
   * a file of those kinds, is damaged or is beyond the limits; NOT_FOUND when it cannot be read.
   */
  async addFile(
    file: string,
    types: readonly AssetType[],
    options: AddOptions = {},
  ): Promise<AssetInfo> {
    // The kind by the first bytes decides which check reads it (and the limits of that kind).
    const kind = assetTypeOfBytes(await readHead(file));
    if (kind !== null && isVideoType(kind)) {
      // The file's tracks tell which of its family it is (the first bytes of an MP4 are those of an M4A).
      return this.#addStreamed(
        file,
        FAMILY[kind] ?? [kind],
        types,
        async (temporary, sha256) => (await checkMediaFile(temporary, sha256, this.media)).type,
        options,
      );
    }
    if (kind !== null && isAudioType(kind)) {
      return this.#addStreamed(
        file,
        [kind],
        types,
        async (temporary) => checkAudioFile(temporary).type,
        options,
      );
    }
    if (
      kind === null &&
      types.some((type) => isVideoType(type) || isAudioType(type) || type === 'm4a')
    ) {
      throw new OrdError('UNSUPPORTED_TYPE', notTakenMessage(types));
    }
    const bytes = await readLimited(file, IMAGE_LIMITS.bytes);
    const { type } = await checkImage(bytes);
    refuseOther(type, types);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const asset = { sha256, type };
    return this.exclusive(async () => {
      await mkdir(this.#options.folder(), { recursive: true });
      // A file the folder has already counts as just added, so that it is kept for a while.
      if (!(await this.files.claim(asset, bytes.length))) {
        await writeFileAtomic(this.files.file(asset), bytes);
      }
      return this.#named(asset, file, bytes.length);
    });
  }

  /**
   * Adds `temporary`, a file the application made in the folder (the output of a conversion):
   * hashed, checked like any file of its kind (so that what a conversion made is read as it is,
   * or the conversion failed) and renamed to its place, or removed when the folder already has the
   * same file. `name` is the name shown for it. CANCELLED when `options.signal` is aborted.
   */
  async addConverted(
    temporary: string,
    name: string,
    types: readonly AssetType[],
    options: AddOptions = {},
  ): Promise<AssetInfo> {
    try {
      const kind = assetTypeOfBytes(await readHead(temporary));
      const { sha256, bytes } = await hashFile(temporary);
      options.progress?.('indexing', null);
      let type: AssetType;
      if (kind !== null && isVideoType(kind)) {
        type = await untilAborted(
          checkMediaFile(temporary, sha256, this.media).then((checked) => checked.type),
          options.signal,
        );
      } else if (kind === 'png') {
        type = (await checkImage(await readLimited(temporary, IMAGE_LIMITS.bytes))).type;
      } else {
        throw new OrdError(
          'UNSUPPORTED_TYPE',
          'The conversion made a file of a kind not used here.',
        );
      }
      refuseOther(type, types);
      throwIfAborted(options.signal);
      const asset = { sha256, type };
      return await this.exclusive(async () => {
        if (!(await this.files.claim(asset, bytes))) {
          await rename(temporary, this.files.file(asset));
        }
        return this.#named(asset, name, bytes);
      });
    } finally {
      await rm(temporary, { force: true });
    }
  }

  /**
   * Adds a video or sound: copied (hashed on the way) to a temporary file of the folder, which
   * `check` reads there (and tells its kind) before it takes its name, so that it is never held
   * whole in memory. `kinds` are the kinds the file may turn out to be; at least one must be asked for.
   */
  async #addStreamed(
    file: string,
    kinds: readonly AssetType[],
    types: readonly AssetType[],
    check: (temporary: string, sha256: string) => Promise<AssetType>,
    options: AddOptions,
  ): Promise<AssetInfo> {
    if (!kinds.some((kind) => types.includes(kind))) refuseOther(kinds[0]!, types);
    const folder = this.#options.folder();
    await mkdir(folder, { recursive: true });
    const temporary = path.join(folder, `${TEMPORARY_PREFIX}${randomBytes(6).toString('hex')}`);
    try {
      const { sha256, bytes } = await copyHashed(file, temporary, options);
      options.progress?.('indexing', null);
      const type = await untilAborted(check(temporary, sha256), options.signal);
      refuseOther(type, types);
      const asset = { sha256, type };
      throwIfAborted(options.signal);
      return await this.exclusive(async () => {
        if (!(await this.files.claim(asset, bytes))) {
          await rename(temporary, this.files.file(asset));
        }
        return this.#named(asset, file, bytes);
      });
    } finally {
      await rm(temporary, { force: true });
    }
  }

  /** `asset`, added from `file`, with its name (the one it was first added with). */
  async #named(
    asset: { sha256: string; type: AssetType },
    file: string,
    bytes: number,
  ): Promise<AssetInfo> {
    const name = keptName(path.basename(file));
    await this.#addNames([{ sha256: asset.sha256, name }]);
    return {
      ...asset,
      name: (await this.#readNames())[asset.sha256] ?? name,
      bytes,
      durationMs: await this.#lengthOf(asset),
    };
  }

  /**
   * How long the file `asset` plays, ms, read from the file once and kept; null when it plays
   * for ever or not at all (see `AssetInfo.durationMs`) or cannot be read.
   */
  async #lengthOf(asset: { sha256: string; type: AssetType }): Promise<number | null> {
    if (this.#lengths.has(asset.sha256)) return this.#lengths.get(asset.sha256) ?? null;
    let length: number | null = null;
    try {
      const file = this.files.file(asset);
      if (isMediaType(asset.type)) length = (await this.media.inspect(file)).facts.durationMs;
      else if (isAudioType(asset.type)) length = checkAudioFile(file).durationMs;
      else if (await mayAnimate(file, asset.type)) {
        length = animationLength(await readLimited(file, IMAGE_LIMITS.bytes));
      }
    } catch {
      return null;
    }
    this.#lengths.set(asset.sha256, length);
    return length;
  }

  /**
   * Starts adding the files of a layout preset (see `AssetFiles.begin`); kept files keep their
   * names. Called within {@link exclusive}, with what then refers to the files.
   */
  async begin(): Promise<AssetImport> {
    const adding = await this.files.begin();
    const assets: LayoutPresetAsset[] = [];
    return {
      target: (asset) => {
        assets.push(asset);
        return adding.target(asset);
      },
      keep: async () => {
        await adding.keep();
        await this.#addNames(assets.map(({ sha256, name }) => ({ sha256, name: keptName(name) })));
      },
      drop: () => adding.drop(),
    };
  }

  /**
   * Removes every file of the folder that neither `keep` nor the library's layout presets nor the export
   * queue use, nor was added or used in the last minutes (see the module's notes), and the
   * temporary files a crash left behind; how many files were removed.
   */
  removeUnused(keep: Iterable<string>): Promise<number> {
    return this.exclusive(async () => {
      const now = this.#now();
      const unused = await this.#unused(keep, now);
      await this.#removeStaleTemporaries(now);
      const gone: string[] = [];
      for (const asset of unused) {
        await rm(this.files.file(asset), { force: true });
        gone.push(asset.sha256);
      }
      if (gone.length > 0) {
        await this.#changeNames((names) => {
          for (const sha256 of gone) delete names[sha256];
        });
      }
      return gone.length;
    });
  }

  /**
   * Moves the file `sha256` to the system's trash with `trash` (its name in `names.json` stays,
   * so that the file is named again when the user restores it). NOT_FOUND when the folder has
   * no such file; IN_USE, the file staying, when an export is reading it or the system cannot
   * move it because another program holds it open.
   */
  trash(sha256: string, trash: TrashItem): Promise<void> {
    return this.exclusive(async () => {
      const found = await this.#locate(sha256);
      if (found === null) throw new OrdError('NOT_FOUND', 'That file is not in the library.');
      // An export that starts reading the file between this check and the move is safe: the
      // move only takes the file away, so the job meets a file that is missing (it draws the
      // Media offline card and ends with a warning, as for any file gone from the library), and
      // a file held open by a reader that already has it is refused by the system (IN_USE).
      if ([...(this.#options.reading?.() ?? [])].includes(sha256)) {
        throw new OrdError('IN_USE', 'An export is reading that file; it cannot be moved now.');
      }
      try {
        await trash(found);
      } catch (error) {
        if (isTrashLock(error)) {
          throw new OrdError('IN_USE', 'That file is in use; close what uses it and try again.');
        }
        throw error;
      }
    });
  }

  /** The path of the file `sha256` in the folder, whichever its kind; null when it has none. */
  async #locate(sha256: string): Promise<string | null> {
    for (const type of ASSET_TYPES) {
      const file = this.files.file({ sha256, type });
      try {
        if ((await stat(file)).isFile()) return file;
      } catch {
        // Not of this kind.
      }
    }
    return null;
  }

  /**
   * How many files {@link removeUnused} would remove now with `keep`, and their bytes (without
   * the temporary files it removes too).
   */
  unusedSize(keep: Iterable<string>): Promise<{ files: number; bytes: number }> {
    return this.exclusive(async () => {
      const unused = await this.#unused(keep, this.#now());
      return { files: unused.length, bytes: unused.reduce((sum, asset) => sum + asset.bytes, 0) };
    });
  }

  /**
   * The files of the folder that neither `keep` nor the layout presets nor the export queue use, and
   * that were not added or used in the last minutes before `now`.
   */
  async #unused(keep: Iterable<string>, now: number): Promise<AssetInfo[]> {
    const used = new Set([...keep, ...(await this.#options.inUse())]);
    const unused: AssetInfo[] = [];
    for (const asset of await this.list()) {
      if (used.has(asset.sha256)) continue;
      try {
        if ((await stat(this.files.file(asset))).mtimeMs > now - GRACE_MS) continue;
      } catch {
        continue;
      }
      unused.push(asset);
    }
    return unused;
  }

  /** Removes the temporary files a crash left behind (a day old), as {@link removeUnused} does. */
  removeStaleTemporaries(): Promise<void> {
    return this.exclusive(() => this.#removeStaleTemporaries(this.#now()));
  }

  #now(): number {
    return this.#options.now?.() ?? Date.now();
  }

  /** Removes imports' and atomic writes' temporary files older than a day. */
  async #removeStaleTemporaries(now: number): Promise<void> {
    const folder = this.#options.folder();
    let entries: string[];
    try {
      entries = await readdir(folder);
    } catch {
      return;
    }
    for (const entry of entries) {
      const target = atomicTemporaryTarget(entry);
      const temporary =
        entry.startsWith(TEMPORARY_PREFIX) ||
        (target !== null && (target === NAMES_FILE || assetOfName(target) !== null));
      if (!temporary) continue;
      const file = path.join(folder, entry);
      try {
        const info = await stat(file);
        if (info.isFile() && info.mtimeMs < now - STALE_TEMPORARY_MS)
          await rm(file, { force: true });
      } catch {
        // Gone meanwhile.
      }
    }
  }

  async #readNames(): Promise<Record<string, string>> {
    try {
      const value: unknown = JSON.parse(
        await readFile(path.join(this.#options.folder(), NAMES_FILE), 'utf8'),
      );
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
      const names: Record<string, string> = {};
      for (const [sha256, name] of Object.entries(value)) {
        if (SHA256_HEX.test(sha256) && typeof name === 'string') names[sha256] = keptName(name);
      }
      return names;
    } catch {
      return {};
    }
  }

  /** Names files that have none yet. */
  #addNames(entries: readonly { sha256: string; name: string }[]): Promise<void> {
    if (entries.length === 0) return Promise.resolve();
    return this.#changeNames((names) => {
      for (const { sha256, name } of entries) names[sha256] ??= name;
    });
  }

  #changeNames(change: (names: Record<string, string>) => void): Promise<void> {
    const next = this.#names.then(async () => {
      const names = await this.#readNames();
      change(names);
      await mkdir(this.#options.folder(), { recursive: true });
      await writeFileAtomic(
        path.join(this.#options.folder(), NAMES_FILE),
        `${JSON.stringify(names, null, 2)}\n`,
      );
    });
    this.#names = next.catch(() => undefined);
    return next;
  }
}

/** How long a picture's animation plays, ms; null for a still picture or an animation that never ends. */
function animationLength(bytes: Uint8Array): number | null {
  const probe = probeImage(bytes);
  if (!probe.ok || probe.info.frames < 2 || probe.info.plays === 0) return null;
  const once = probe.info.durations.reduce((sum, duration) => sum + duration, 0);
  return once > 0 ? once * probe.info.plays : null;
}

/**
 * Whether the picture `file` of kind `type` can be an animation, told from its first bytes alone,
 * so that a listing does not read stills whole: a PNG or JPEG never is here (an animated PNG is
 * read as a still), a WebP is when its extended header says so, a GIF may be (its frames must be
 * counted).
 */
async function mayAnimate(file: string, type: AssetType): Promise<boolean> {
  if (type === 'gif') return true;
  if (type !== 'webp') return false;
  const handle = await open(file, 'r');
  try {
    const head = new Uint8Array(32);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    // `RIFF`, size, `WEBP`, then `VP8X` whose flags byte has the animation bit (0x02).
    const text = new TextDecoder('latin1').decode(head.subarray(0, bytesRead));
    return text.slice(12, 16) === 'VP8X' && bytesRead > 20 && (head[20]! & 0x02) !== 0;
  } finally {
    await handle.close();
  }
}

/** What is said of a file whose kind is none of those a request takes (`types` has a video or sound). */
function notTakenMessage(types: readonly AssetType[]): string {
  const sound = 'an MP3, Ogg, WAV or FLAC sound file';
  if (types.every((type) => SOUND_TYPES.includes(type as never)))
    return `The file is not ${sound}.`;
  const media = 'a PNG, JPEG, WebP or GIF picture, nor an MP4, MOV, WebM or Matroska video';
  return `The file is not ${media}${types.some(isAudioType) ? `, nor ${sound}` : ''}.`;
}

/** UNSUPPORTED_TYPE unless `type` is one of `types`. */
function refuseOther(type: AssetType, types: readonly AssetType[]): void {
  if (!types.includes(type)) {
    throw new OrdError('UNSUPPORTED_TYPE', `A ${type.toUpperCase()} file cannot be used here.`);
  }
}

/** How many leading bytes tell a file's kind. */
const HEAD_BYTES = 12;

/** The first bytes of `file` (fewer for a shorter file); NOT_FOUND when it cannot be read. */
async function readHead(file: string): Promise<Uint8Array> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, 'r');
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
  }
  try {
    if (!(await handle.stat()).isFile()) throw new OrdError('NOT_FOUND', 'That is not a file.');
    const head = new Uint8Array(HEAD_BYTES);
    const { bytesRead } = await handle.read(head, 0, HEAD_BYTES, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** The larger-than-the-limit refusal. */
function tooLarge(limit: number): OrdError {
  return new OrdError('UNSUPPORTED_TYPE', `The file is larger than ${limit / 1024 / 1024} MB.`);
}

/** The error of a cancelled import. */
function cancelled(): OrdError {
  return new OrdError('CANCELLED', 'The import was cancelled.');
}

/** Throws CANCELLED when `signal` was aborted. */
function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw cancelled();
}

/**
 * `task`'s result, or CANCELLED as soon as `signal` is aborted (`task` goes on in its worker and
 * its result is dropped: the workers cannot be interrupted).
 */
function untilAborted<T>(task: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return task;
  if (signal.aborted) {
    task.catch(() => undefined);
    return Promise.reject(cancelled());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(cancelled());
    signal.addEventListener('abort', onAbort, { once: true });
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** How often the copy tells how far it is, ms. */
const COPY_PROGRESS_MS = 250;

/**
 * Copies `file` to `target` (a new file), hashing it on the way: its SHA-256 and size. The copy
 * stops with CANCELLED when `options.signal` is aborted; one whose source changed meanwhile (its
 * size or modification time is not what it was when the copy began: another program is writing
 * to it) fails with IN_USE, since what was copied is not one state of the file.
 */
async function copyHashed(
  file: string,
  target: string,
  options: AddOptions,
): Promise<{ sha256: string; bytes: number }> {
  let source: Awaited<ReturnType<typeof open>>;
  try {
    source = await open(file, 'r');
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
  }
  try {
    const info = await source.stat();
    if (!info.isFile()) throw new OrdError('NOT_FOUND', 'That is not a file.');
    const sink = await open(target, 'wx');
    try {
      const hash = createHash('sha256');
      const buffer = new Uint8Array(1024 * 1024);
      let bytes = 0;
      let reported = 0;
      for (;;) {
        throwIfAborted(options.signal);
        const { bytesRead } = await source.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        bytes += bytesRead;
        const part = buffer.subarray(0, bytesRead);
        hash.update(part);
        await sink.write(part);
        const now = Date.now();
        if (options.progress !== undefined && now - reported >= COPY_PROGRESS_MS) {
          reported = now;
          options.progress('copying', info.size === 0 ? 1 : Math.min(1, bytes / info.size));
        }
      }
      const after = await source.stat();
      if (bytes !== info.size || after.size !== info.size || after.mtimeMs !== info.mtimeMs) {
        throw new OrdError(
          'IN_USE',
          'The file changed while it was being copied. Is another program still writing it?',
        );
      }
      options.progress?.('copying', 1);
      return { sha256: hash.digest('hex'), bytes };
    } finally {
      await sink.close();
    }
  } finally {
    await source.close();
  }
}

/** The whole file `file`, of at most `limit` bytes. */
async function readLimited(file: string, limit: number): Promise<Uint8Array> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, 'r');
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new OrdError('NOT_FOUND', 'That is not a file.');
    if (info.size > limit) throw tooLarge(limit);
    // Room for the size it has and one byte more: a file that grew since is refused, not cut.
    const buffer = new Uint8Array(info.size + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > info.size) throw tooLarge(limit);
    }
    return buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
}
