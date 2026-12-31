// The library's asset folder as the application uses it: a file is added only once it passed its
// checks, and removed only when nothing uses it and it was not added or used in the last minutes.

import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { ASSET_TYPES, IMAGE_LIMITS, assetTypeOfBytes, isLinkKey } from '@ord/core';
import type { AssetChannels, AssetInfo, AssetType, KeptAsset, LayoutPresetAsset } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { isTrashLock } from '../fs/file-locks.ts';
import { hashFile } from '../fs/file-hash.ts';
import type { TrashItem } from '../fs/trash.ts';
import { AssetFiles, TEMPORARY_PREFIX } from './asset-files.ts';
import { AssetNames } from './asset-names.ts';
import { removeTemporaries } from './asset-temporaries.ts';
import { AssetUseReader } from './asset-uses.ts';
import type { Uses } from './asset-uses.ts';
import { copyHashed, readHead, readLimited, throwIfAborted, untilAborted } from './file-io.ts';
import type { AddOptions } from './file-io.ts';
import type { AssetImport } from './asset-files.ts';
import { checkAudioFile } from './audio-check.ts';
import { checkImage } from './image-check.ts';
import { whyNotCleaned } from '../media/list-health.ts';
import { LinkRegistry } from '../media/link-registry.ts';
import type { FileRecord, LinkRecord } from '../media/link-registry.ts';
import { checkMediaFile, inProcessChecks } from './media-check.ts';
import type { MediaChecks } from './media-check.ts';
import {
  animationLength,
  assetOfName,
  isAudioType,
  isMediaType,
  isVideoType,
  FAMILY,
  keptName,
  mayAnimate,
  notTakenMessage,
  refuseOther,
} from './asset-kinds.ts';

/**
 * How long the name and the record of a file that is no longer in the folder are kept, ms: a file
 * the user moved to the system's trash and restores within this time is named as before.
 */
const MISSING_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** How old a temporary file must be to be taken as one a crash left behind, ms. */
const STALE_TEMPORARY_MS = 24 * 60 * 60 * 1000;

const UNREAD_USES = 'What uses the files could not be read, so any file may be in use.';

export interface AssetLibraryOptions {
  folder(): string;
  /** Fails when it cannot tell which files are used; then nothing is removed. */
  inUse(): Promise<Iterable<string>>;
  /**
   * A number that is another one after each write to what `inUse` reads; without it a removal
   * reads that anew before each file.
   */
  usesChanged?(): number;
  /**
   * The hashes of the files something is reading right now (a running export): such a file is
   * not moved to the trash. None when it is not given.
   */
  reading?(): Iterable<string>;
  refuseWrites?(): Promise<void>;
  now?: () => number;
  /** What reads the movies and sounds that are added: the application's workers (in the calling thread when not given). */
  media?: MediaChecks;
  forgetCaches?: (key: string) => Promise<void>;
  warn?: (message: string, error?: unknown) => void;
  realpath?: (file: string) => Promise<string>;
}

export class AssetLibrary {
  readonly files: AssetFiles;
  readonly #options: AssetLibraryOptions;
  readonly #names: AssetNames;
  readonly #uses: AssetUseReader;
  #turn: Promise<unknown> = Promise.resolve();
  /** How long each file plays, by hash: a file's content never changes under its hash. */
  readonly #lengths = new Map<string, number | null>();
  readonly media: MediaChecks;
  readonly links: LinkRegistry;

  constructor(options: AssetLibraryOptions) {
    this.#options = options;
    this.media = options.media ?? inProcessChecks;
    this.files = new AssetFiles(options.folder, () => this.refuseWrites());
    this.#names = new AssetNames(options.folder, options.warn ?? (() => {}));
    this.links = new LinkRegistry({
      folder: options.folder,
      refuseWrites: () => this.refuseWrites(),
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.forgetCaches === undefined ? {} : { forgetCaches: options.forgetCaches }),
      ...(options.realpath === undefined ? {} : { realpath: options.realpath }),
    });
    this.#uses = new AssetUseReader({
      files: this.files,
      links: this.links,
      inUse: () => options.inUse(),
      usesChanged: () => options.usesChanged?.(),
      whyNotCleaned: () => this.whyNotCleaned(),
    });
  }

  async refuseWrites(): Promise<void> {
    await this.#options.refuseWrites?.();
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

  /**
   * The file to read for the linked file `key`: the library's copy when it has one, else the
   * original when it is the file that was linked; otherwise why it cannot be read now.
   */
  resolveLinked(
    key: string,
  ): Promise<{ ok: true; file: string } | { ok: false; state: 'offline' | 'changed' }> {
    return this.links.resolve(key, async (sha256, type) => {
      const file = this.files.file({ sha256, type });
      return (await stat(file).then(
        (info) => info.isFile(),
        () => false,
      ))
        ? file
        : null;
    });
  }

  /**
   * The link's own copy goes to the system's trash (a copy the library held already stays); the
   * original is not touched. IN_USE, with the link kept, when an export is reading the copy or the
   * system cannot move it.
   */
  removeLink(key: string, trash: TrashItem): Promise<void> {
    return this.exclusive(async () => {
      const record = await this.links.known(key);
      const own = record.copy !== null && record.copyShared !== true ? record.copy : null;
      const file = own === null ? null : await this.#locate(own);
      // Before the link is forgotten: a copy that cannot be moved leaves the link as it was.
      if (own !== null && file !== null) await this.#moveToTrash(own, file, trash);
      // The copy is in the trash now: every record of it is dropped even if one write fails,
      // so that no record is left pointing at a file that is gone. The first failure is thrown.
      const steps: (() => Promise<void>)[] = [() => this.links.remove(key)];
      if (own !== null) {
        steps.push(
          () =>
            this.#names.change((names) => {
              delete names[own];
            }),
          () => this.links.forgetFiles([own]),
        );
      }
      let failure: { error: unknown } | null = null;
      for (const step of steps) {
        try {
          await step();
        } catch (error) {
          failure ??= { error };
        }
      }
      if (failure !== null) throw failure.error;
    });
  }

  /** Why any file may be in use, so that nothing is cleaned up (a sentence for the user); null when that can be told. */
  whyNotCleaned(): Promise<string | null> {
    return whyNotCleaned(this.#options.folder());
  }

  /** The file `key` (a SHA-256 or a link key) as `list` gives it; NOT_FOUND when the library has no such file. */
  async info(key: string): Promise<AssetInfo> {
    const found = (await this.list()).find((asset) => asset.sha256 === key);
    if (found === undefined) throw new OrdError('NOT_FOUND', 'That file is not in the library.');
    return found;
  }

  async list(): Promise<AssetInfo[]> {
    const folder = this.#options.folder();
    let entries: string[];
    try {
      entries = await readdir(folder);
    } catch {
      return [];
    }
    const names = await this.#names.read();
    // A record that cannot be read (a disk that fails) leaves the files that are
    // held in the library listed, without what is recorded of them or the links; changes are refused.
    const records = await this.links.fileRecords().catch(() => new Map<string, FileRecord>());
    const links = await this.links.links().catch(() => new Map<string, LinkRecord>());
    // The copy of a linked file is listed as the link (which reads it).
    const copies = new Set(
      [...links.values()].flatMap((link) =>
        link.copy === null || link.copyShared === true ? [] : [link.copy],
      ),
    );
    const assets: AssetInfo[] = [];
    for (const entry of entries) {
      const asset = assetOfName(entry);
      if (asset === null || copies.has(asset.sha256)) continue;
      let bytes: number;
      let lastUsedMs: number;
      try {
        const info = await stat(path.join(folder, entry));
        if (!info.isFile()) continue;
        bytes = info.size;
        // `claim` sets the modification time whenever a project or layout preset takes the file.
        lastUsedMs = Math.floor(info.mtimeMs);
      } catch {
        continue;
      }
      const record = records.get(asset.sha256);
      assets.push({
        ...asset,
        name: record?.beatmapVideo?.title ?? names[asset.sha256] ?? entry,
        bytes,
        lastUsedMs,
        durationMs: await this.#lengthOf(asset),
        ...(record?.sounds === undefined ? {} : { sounds: record.sounds }),
        ...(record?.converted == null ? {} : { converted: record.converted }),
        ...(record?.beatmapVideo === undefined ? {} : { beatmapVideo: record.beatmapVideo }),
      });
    }
    for (const [key, link] of links) {
      assets.push({
        sha256: key,
        type: link.type,
        name: link.beatmapVideo?.title ?? link.name,
        bytes: link.bytes,
        lastUsedMs: Date.parse(link.linkedAt) || 0,
        durationMs: link.durationMs,
        linked: true,
        ...(link.copy === null ? {} : { copied: true as const }),
        ...(link.sounds === undefined ? {} : { sounds: link.sounds }),
        ...(link.beatmapVideo === undefined ? {} : { beatmapVideo: link.beatmapVideo }),
      });
    }
    return assets.sort((a, b) => a.name.localeCompare(b.name) || a.sha256.localeCompare(b.sha256));
  }

  /**
   * A file the folder already has is kept as it was, its name too. UNSUPPORTED_TYPE when it is not
   * one of `types`, is damaged or is beyond the limits; NOT_FOUND when it cannot be read; NO_SPACE
   * or WRITE_FAILED when the folder cannot take it.
   */
  async addFile(
    file: string,
    types: readonly AssetType[],
    options: AddOptions = {},
  ): Promise<AssetInfo> {
    try {
      return await this.#addFile(file, types, options);
    } catch (error) {
      throw filesystemFailure(error, 'the file was not added', 'both') ?? error;
    }
  }

  async #addFile(
    file: string,
    types: readonly AssetType[],
    options: AddOptions,
  ): Promise<AssetInfo> {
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
    return this.#addPicture(await readLimited(file, IMAGE_LIMITS.bytes), file, types);
  }

  addPng(bytes: Uint8Array, name: string): Promise<AssetInfo> {
    return this.addPicture(bytes, name, ['png']);
  }

  async addPicture(
    bytes: Uint8Array,
    name: string,
    types: readonly AssetType[],
  ): Promise<AssetInfo> {
    try {
      return await this.#addPicture(bytes, name, types);
    } catch (error) {
      throw filesystemFailure(error, 'the picture was not added', 'write') ?? error;
    }
  }

  async #addPicture(
    bytes: Uint8Array,
    name: string,
    types: readonly AssetType[],
  ): Promise<AssetInfo> {
    const { type } = await checkImage(bytes);
    refuseOther(type, types);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const asset = { sha256, type };
    return this.exclusive(async () => {
      await this.refuseWrites();
      await mkdir(this.#options.folder(), { recursive: true });
      // A file the folder has already counts as just added, so that it is kept for a while.
      if (!(await this.files.claim(asset, bytes.length))) {
        await writeFileAtomic(this.files.file(asset), bytes);
      }
      return this.#named(asset, name, bytes.length);
    });
  }

  /**
   * Checked like any file of its kind, so that a faulty conversion fails here; removed when the
   * folder already has the same file. CANCELLED when `options.signal` is aborted.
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
        const checked = await untilAborted(
          checkMediaFile(temporary, sha256, this.media),
          options.signal,
        );
        // A conversion turns the picture upright (a rotation tag is applied while converting).
        if (checked.rotated) {
          throw new OrdError('UNSUPPORTED_TYPE', 'The converted file is still rotated.');
        }
        type = checked.type;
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
        await this.refuseWrites();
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
   * Copied to a temporary file of the folder that `check` reads there, so that it is never held
   * whole in memory. At least one of `kinds` must be asked for.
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
    await this.refuseWrites();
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
        await this.refuseWrites();
        if (!(await this.files.claim(asset, bytes))) {
          await rename(temporary, this.files.file(asset));
        } else {
          options.existed?.();
        }
        return this.#named(asset, file, bytes);
      });
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async #named(
    asset: { sha256: string; type: AssetType },
    file: string,
    bytes: number,
  ): Promise<AssetInfo> {
    const name = keptName(path.basename(file));
    await this.#names.add([{ sha256: asset.sha256, name }]);
    return {
      ...asset,
      name: (await this.#names.read())[asset.sha256] ?? name,
      bytes,
      lastUsedMs: Math.floor((await stat(this.files.file(asset))).mtimeMs),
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

  /** Call within {@link exclusive}, with what then refers to the files. */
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
        await this.#names.add(assets.map(({ sha256, name }) => ({ sha256, name: keptName(name) })));
      },
      drop: () => adding.drop(),
      takeBack: () => adding.takeBack(),
    };
  }

  /**
   * With `only`, just those files (what the user was shown); one of them that is in use now stays.
   * A file that cannot be moved stays, and the others still go.
   */
  removeUnused(
    keep: Iterable<string>,
    trash: TrashItem,
    only: readonly string[] | null = null,
  ): Promise<AssetChannels['assets.removeUnused']['response']> {
    return this.exclusive(async () => {
      const now = this.#now();
      const chosen = only === null ? null : new Set(only);
      const kept: KeptAsset[] = [];
      const keepOne = (why: KeptAsset): void => {
        if (chosen?.has(why.sha256) === true) kept.push(why);
      };
      const judged = await this.#judge(keep, now);
      judged.kept.forEach(keepOne);
      const unused = judged.unused.filter((asset) => chosen === null || chosen.has(asset.sha256));
      await removeTemporaries(this.#options.folder(), now, STALE_TEMPORARY_MS);
      let { uses } = judged;
      const gone = new Set<string>();
      const failed: { sha256: string; inUse: boolean }[] = [];
      const links: string[] = [];
      for (const asset of unused) {
        // The files before took a while, and the application was not stopped meanwhile.
        uses = await this.#uses.again(keep, uses).catch((error: unknown) => {
          this.#options.warn?.('What uses the files could not be read.', error);
          const unsure = error instanceof OrdError ? error.message : UNREAD_USES;
          return { ...uses, unsure, version: null };
        });
        const why = await this.#uses.whyKept(asset, uses, now);
        if (why !== null) {
          keepOne(why);
          continue;
        }
        // A linked file is only forgotten: the original is never touched.
        if (asset.linked === true) {
          links.push(asset.sha256);
          continue;
        }
        try {
          await this.#moveToTrash(asset.sha256, this.files.file(asset), trash);
          gone.add(asset.sha256);
        } catch (error) {
          const inUse = error instanceof OrdError && error.code === 'IN_USE';
          failed.push({ sha256: asset.sha256, inUse });
          this.#options.warn?.('An unused file could not be moved to the trash.', error);
        }
      }
      const linksLeft = await this.#removeLinks(links);
      const linksGone = links.length - linksLeft.length;
      await this.#restartMissing([...gone]);
      await this.#forgetMissing().catch((error: unknown) =>
        this.#options.warn?.('Old records of the asset folder were not forgotten.', error),
      );
      return {
        removed: gone.size + linksGone,
        ...(linksGone === 0 ? {} : { links: linksGone }),
        ...(failed.length === 0 ? {} : { failed }),
        ...(linksLeft.length === 0 ? {} : { linksLeft }),
        ...(kept.length === 0 ? {} : { kept }),
      };
    });
  }

  /** Removes the links `keys`; resolves to those that are still there. */
  async #removeLinks(keys: readonly string[]): Promise<string[]> {
    try {
      await this.links.removeUnused(keys);
      return [];
    } catch (error) {
      this.#options.warn?.('The unused links could not be removed.', error);
      const links = await this.links.links().catch(() => null);
      return keys.filter((key) => links?.has(key) ?? true);
    }
  }

  async #restartMissing(gone: readonly string[]): Promise<void> {
    await this.links
      .restartMissing(gone)
      .catch((error: unknown) =>
        this.#options.warn?.('When a file left the library could not be recorded.', error),
      );
  }

  /**
   * Only records change, never a file. Does nothing when the folder cannot be read (a drive that is
   * not there now) or the records cannot be relied on. `MISSING_KEEP_MS` counts from when a file
   * was first seen missing, so that a file restored from the system's trash keeps its name.
   */
  forgetLongMissing(): Promise<void> {
    return this.exclusive(() => this.#forgetMissing());
  }

  async #forgetMissing(): Promise<void> {
    let entries: string[];
    try {
      entries = await readdir(this.#options.folder());
    } catch {
      return;
    }
    if ((await this.whyNotCleaned()) !== null) return;
    const held = new Set<string>();
    for (const entry of entries) {
      const asset = assetOfName(entry);
      if (asset !== null) held.add(asset.sha256);
    }
    const recorded = new Set([
      ...Object.keys(await this.#names.read()),
      ...(await this.links.recordedHashes()),
    ]);
    const missing = new Set([...recorded].filter((sha256) => !held.has(sha256)));
    const gone = await this.links.sweepMissing(missing, MISSING_KEEP_MS);
    if (gone.length === 0) return;
    await this.#names.change((names) => {
      for (const sha256 of gone) delete names[sha256];
    });
  }

  /**
   * Its name in `names.json` stays, so that the file is named again when the user restores it.
   * NOT_FOUND when the folder has no such file; IN_USE, the file staying, when an export is reading
   * it or another program holds it open.
   */
  trash(sha256: string, trash: TrashItem): Promise<void> {
    return this.exclusive(async () => {
      if (isLinkKey(sha256)) {
        throw new OrdError(
          'BAD_REQUEST',
          'A linked file is not in the library: remove its link instead.',
        );
      }
      const found = await this.#locate(sha256);
      if (found === null) throw new OrdError('NOT_FOUND', 'That file is not in the library.');
      await this.#moveToTrash(sha256, found, trash);
      await this.#restartMissing([sha256]);
    });
  }

  async #moveToTrash(sha256: string, file: string, trash: TrashItem): Promise<void> {
    // An export that starts reading the file after this check is safe: it meets a missing file (the
    // Media offline card and a warning, as for any file gone from the library), and a file that a
    // reader already holds open is refused by the system (IN_USE).
    if ([...(this.#options.reading?.() ?? [])].includes(sha256)) {
      throw new OrdError('IN_USE', 'An export is reading that file; it cannot be moved now.');
    }
    try {
      await trash(file);
    } catch (error) {
      if (isTrashLock(error)) {
        throw new OrdError('IN_USE', 'That file is in use; close what uses it and try again.');
      }
      throw error;
    }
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
   * What {@link removeUnused} would remove now with `keep` (temporary files left out), and why each
   * other file is kept: the media library lists both from this one judgement.
   */
  unusedFiles(keep: Iterable<string>): Promise<{
    files: { sha256: string; name: string; bytes: number; linked: boolean }[];
    kept: KeptAsset[];
  }> {
    return this.exclusive(async () => {
      const { unused, kept } = await this.#judge(keep, this.#now());
      return {
        files: unused.map((asset) => ({
          sha256: asset.sha256,
          name: asset.name,
          bytes: asset.linked === true ? 0 : asset.bytes,
          linked: asset.linked === true,
        })),
        kept,
      };
    });
  }

  async #judge(
    keep: Iterable<string>,
    now: number,
  ): Promise<{ unused: AssetInfo[]; kept: KeptAsset[]; uses: Uses }> {
    const uses = await this.#uses.read(keep);
    const unused: AssetInfo[] = [];
    const kept: KeptAsset[] = [];
    for (const asset of await this.list()) {
      const why = await this.#uses.whyKept(asset, uses, now);
      if (why === null) unused.push(asset);
      else kept.push(why);
    }
    return { unused, kept, uses };
  }

  removeStaleTemporaries(maxAgeMs: number = STALE_TEMPORARY_MS): Promise<void> {
    return this.exclusive(() => removeTemporaries(this.#options.folder(), this.#now(), maxAgeMs));
  }

  /**
   * Removes every temporary file, whatever its age. At startup, before any import can begin,
   * nothing else is writing one; file times are not compared because a file system's clock can
   * be a little ahead of the process's.
   */
  removeAllTemporaries(): Promise<void> {
    return this.exclusive(() => removeTemporaries(this.#options.folder(), null, 0));
  }

  #now(): number {
    return this.#options.now?.() ?? Date.now();
  }
}
