/**
 * The library's asset folder as the application uses it: the files of the elements the user adds
 * (pictures now, videos later), each kept once as `<sha256>.<ext>` (see `asset-files.ts`), with
 * the name each had when it was added (`names.json`, only for showing; a file without a name
 * there is shown by its hash).
 *
 * A file is added only once it passed the checks (`image-check.ts`): it is read whole (within the
 * limit, never more), checked, hashed and written under a temporary name that then takes its
 * place, so that the folder never holds a file cut short. A file is removed only when nothing
 * uses it: no file the caller keeps (the page's projects), no style profile and no job of the
 * export queue (see {@link AssetLibraryOptions.inUse}), and only when it was not added or used
 * in the last minutes: what is about to refer to it (a profile being saved, an import the page
 * applies, a command line export) is not counted yet. Adding files and removing them run one
 * at a time ({@link AssetLibrary.exclusive}), so that a removal never sees a file half added.
 * Temporary files left behind by a crash are removed a day later.
 */

import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { ASSET_TYPES, IMAGE_LIMITS, SHA256_HEX, assetEntryName } from '@ord/core';
import type { AssetInfo, AssetType, ProfileAsset } from '@ord/core';
import { atomicTemporaryTarget, writeFileAtomic } from '../atomic-write.ts';
import { OrdError } from '../errors.ts';
import { AssetFiles, TEMPORARY_PREFIX } from './asset-files.ts';
import type { AssetImport } from './asset-files.ts';
import { checkImage } from './image-check.ts';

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
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point.
  const plain = path.basename(name.replaceAll('\\', '/')).replace(/[\u0000-\u001f\u007f]/g, '');
  return [...plain].slice(0, MAX_NAME).join('') || 'file';
}

export interface AssetLibraryOptions {
  /** The asset folder (the library's, which can move). */
  folder(): string;
  /**
   * The hashes of the files the library's profiles and the export queue use; it throws when it
   * cannot tell (then nothing is removed).
   */
  inUse(): Promise<Iterable<string>>;
  /** The time now, ms since 1970 (the system's by default; tests pass their own). */
  now?: () => number;
}

export class AssetLibrary {
  /** The files by hash, for style profiles. */
  readonly files: AssetFiles;
  readonly #options: AssetLibraryOptions;
  /** Changes of the names file, one after another. */
  #names: Promise<unknown> = Promise.resolve();
  /** The last of the additions and removals, which run one at a time. */
  #turn: Promise<unknown> = Promise.resolve();

  constructor(options: AssetLibraryOptions) {
    this.#options = options;
    this.files = new AssetFiles(options.folder);
  }

  /**
   * Runs `task` once every addition or removal before it ended, and before any after it starts:
   * what adds files and then refers to them (a profile import, a save) runs in one task, so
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
      assets.push({ ...asset, name: names[asset.sha256] ?? entry, bytes });
    }
    return assets.sort((a, b) => a.name.localeCompare(b.name) || a.sha256.localeCompare(b.sha256));
  }

  /**
   * Adds the picture `file` (one of `types`) to the folder once it passed the checks; a file the
   * folder already has is kept as it was (its name too). UNSUPPORTED_TYPE when it is not a
   * picture of those kinds, is damaged or is beyond the limits; NOT_FOUND when it cannot be read.
   */
  async addFile(file: string, types: readonly AssetType[]): Promise<AssetInfo> {
    const bytes = await readLimited(file, IMAGE_LIMITS.bytes);
    const info = await checkImage(bytes);
    if (!types.includes(info.type)) {
      throw new OrdError(
        'UNSUPPORTED_TYPE',
        `A ${info.type.toUpperCase()} file cannot be used here.`,
      );
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const asset = { sha256, type: info.type };
    return this.exclusive(async () => {
      await mkdir(this.#options.folder(), { recursive: true });
      // A file the folder has already counts as just added, so that it is kept for a while.
      if (!(await this.files.claim(asset, bytes.length))) {
        await writeFileAtomic(this.files.file(asset), bytes);
      }
      const name = keptName(path.basename(file));
      await this.#addNames([{ sha256, name }]);
      return { ...asset, name: (await this.#readNames())[sha256] ?? name, bytes: bytes.length };
    });
  }

  /**
   * Starts adding the files of a style profile (see `AssetFiles.begin`); kept files keep their
   * names. Called within {@link exclusive}, with what then refers to the files.
   */
  async begin(): Promise<AssetImport> {
    const adding = await this.files.begin();
    const assets: ProfileAsset[] = [];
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
   * Removes every file of the folder that neither `keep` nor the library's profiles nor the export
   * queue use, nor was added or used in the last minutes (see the module's notes), and the
   * temporary files a crash left behind; how many files were removed.
   */
  removeUnused(keep: Iterable<string>): Promise<number> {
    return this.exclusive(async () => {
      const used = new Set([...keep, ...(await this.#options.inUse())]);
      const now = this.#now();
      await this.#removeStaleTemporaries(now);
      const gone: string[] = [];
      for (const asset of await this.list()) {
        if (used.has(asset.sha256)) continue;
        const file = this.files.file(asset);
        try {
          if ((await stat(file)).mtimeMs > now - GRACE_MS) continue;
        } catch {
          continue;
        }
        await rm(file, { force: true });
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
    if (info.size > limit) {
      throw new OrdError(
        'UNSUPPORTED_TYPE',
        `The picture is larger than ${limit / 1024 / 1024} MB.`,
      );
    }
    // Read up to one byte more than the limit: a file that grew since is refused, not cut.
    const buffer = new Uint8Array(limit + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > limit) {
        throw new OrdError(
          'UNSUPPORTED_TYPE',
          `The picture is larger than ${limit / 1024 / 1024} MB.`,
        );
      }
    }
    return buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
}
