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
import { keptByGrace, keptInUse } from './asset-grace.ts';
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

/** What is in use, as read once (see {@link AssetLibraryOptions.usesChanged}). */
interface Uses {
  readonly used: ReadonlySet<string>;
  /** Why any file may be in use; null when that can be told. */
  readonly unsure: string | null;
  /** What `#usesVersion` gave before the reading. */
  readonly version: string | null;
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
  /** The time now, ms since 1970 (the system's by default; tests pass their own). */
  now?: () => number;
  /** What reads the movies and sounds that are added: the application's workers (in the calling thread when not given). */
  media?: MediaChecks;
  /** Removes what was made for the linked file `key` (its media index and peaks) when its registration is removed or the file behind it is another. */
  forgetCaches?: (key: string) => Promise<void>;
  warn?: (message: string, error?: unknown) => void;
  /** The path of a file as the system spells it, for the linked files (tests pass their own). */
  realpath?: (file: string) => Promise<string>;
}

export class AssetLibrary {
  /** The files by hash, for layout presets. */
  readonly files: AssetFiles;
  readonly #options: AssetLibraryOptions;
  readonly #names: AssetNames;
  /** The last of the additions and removals, which run one at a time. */
  #turn: Promise<unknown> = Promise.resolve();
  /** How long each file plays, by hash: a file's content never changes under its hash. */
  readonly #lengths = new Map<string, number | null>();
  /** What reads the movies and sounds; also for what imports files (layout presets, projects). */
  readonly media: MediaChecks;
  /** The files the library points to instead of holding them, and what it records of the files it holds (`media.json`). */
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
   * Forgets the link `key`, and moves the copy "Copy into library" made of it to the system's
   * trash (through `trash`) when that copy was the link's own (a copy the library held already,
   * which something else may use, stays). The original is not touched. IN_USE, with the link
   * kept, when an export is reading the copy or the system cannot move it.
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

  /** Every file of the folder, by name. */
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
   * Adds the picture, video or sound `file` (one of `types`) to the folder once it passed the checks; a
   * file the folder already has is kept as it was (its name too). UNSUPPORTED_TYPE when it is not
   * a file of those kinds, is damaged or is beyond the limits; NOT_FOUND when it cannot be read;
   * NO_SPACE or WRITE_FAILED when the folder cannot take it.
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
    return this.#addPicture(await readLimited(file, IMAGE_LIMITS.bytes), file, types);
  }

  /** Adds the PNG picture `bytes` the application drew, shown as `name` (see `addFile`). */
  addPng(bytes: Uint8Array, name: string): Promise<AssetInfo> {
    return this.addPicture(bytes, name, ['png']);
  }

  /** Adds the picture `bytes`, shown as `name`, when its kind is one of `types` (see `addFile`). */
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

  /** `asset`, added from `file`, with its name (the one it was first added with). */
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
        await this.#names.add(assets.map(({ sha256, name }) => ({ sha256, name: keptName(name) })));
      },
      drop: () => adding.drop(),
    };
  }

  /**
   * Moves to the system's trash every file of the folder that neither `keep` nor the library's layout presets nor the export
   * queue use, nor was added or used in the last minutes (see the module's notes), and the
   * temporary files a crash left behind. With `only`, just the files of it (what the user was shown);
   * a file of it that is in use now stays. One that cannot be moved stays, and the others still go.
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
        uses = await this.#usesNow(keep, uses).catch((error: unknown) => {
          this.#options.warn?.('What uses the files could not be read.', error);
          const unsure = error instanceof OrdError ? error.message : UNREAD_USES;
          return { ...uses, unsure, version: null };
        });
        const why = await this.#whyKept(asset, uses, now);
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

  /** The files `gone` were moved to the trash now: what is recorded of them is kept from now on. */
  async #restartMissing(gone: readonly string[]): Promise<void> {
    await this.links
      .restartMissing(gone)
      .catch((error: unknown) =>
        this.#options.warn?.('When a file left the library could not be recorded.', error),
      );
  }

  /**
   * Forgets the names and file records of files that have been missing from the folder for 30 days
   * or more (the first time a file is seen missing is kept, so that restoring it from the system's
   * trash within that time still finds its name). Only records change, never a file. Does
   * nothing when the folder cannot be read (a drive that is not there now), or the records cannot
   * be relied on.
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
   * Moves the file `sha256` to the system's trash with `trash` (its name in `names.json` stays,
   * so that the file is named again when the user restores it). NOT_FOUND when the folder has
   * no such file; IN_USE, the file staying, when an export is reading it or the system cannot
   * move it because another program holds it open.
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
    // An export that starts reading the file between this check and the move is safe: the
    // move only takes the file away, so the job meets a file that is missing (it draws the
    // Media offline card and ends with a warning, as for any file gone from the library), and
    // a file held open by a reader that already has it is refused by the system (IN_USE).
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
   * The files {@link removeUnused} would remove now with `keep` (without the temporary files it
   * removes too), with what the library holds of each, and why each of the others is kept: the media
   * library lists both from this one judgement.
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

  /**
   * The files of the folder that neither `keep` nor the layout presets nor the export queue use,
   * and that were not added or used in the last minutes before `now` (`unused`), and for every
   * other file why it stays (`kept`).
   */
  async #judge(
    keep: Iterable<string>,
    now: number,
  ): Promise<{ unused: AssetInfo[]; kept: KeptAsset[]; uses: Uses }> {
    const uses = await this.#readUses(keep);
    const unused: AssetInfo[] = [];
    const kept: KeptAsset[] = [];
    for (const asset of await this.list()) {
      const why = await this.#whyKept(asset, uses, now);
      if (why === null) unused.push(asset);
      else kept.push(why);
    }
    return { unused, kept, uses };
  }

  #usesVersion(): string | null {
    const changed = this.#options.usesChanged?.();
    return changed === undefined ? null : `${changed} ${this.links.changes}`;
  }

  /** `last` while nothing was written since it was read, else what is in use now. */
  async #usesNow(keep: Iterable<string>, last: Uses): Promise<Uses> {
    const same = last.version !== null && last.version === this.#usesVersion();
    return same ? last : this.#readUses(keep);
  }

  async #readUses(keep: Iterable<string>): Promise<Uses> {
    // Before the reading: a write during it is then met by the next look.
    const version = this.#usesVersion();
    const used = new Set([...keep, ...(await this.#options.inUse())]);
    // Before the check: a list that is damaged between the two is then not taken for an empty one.
    const links = await this.links.links().catch(() => null);
    const unsure = await this.whyNotCleaned();
    if (unsure === null) {
      // The copy a link reads is in use as long as the link is.
      for (const link of (links ?? (await this.links.links())).values()) {
        if (link.copy !== null) used.add(link.copy);
      }
    }
    return { used, unsure, version };
  }

  /** Why `asset` stays by `uses`; null when nothing uses it and it is old enough to go. */
  async #whyKept(asset: AssetInfo, uses: Uses, now: number): Promise<KeptAsset | null> {
    if (uses.used.has(asset.sha256)) return keptInUse(asset.sha256);
    if (uses.unsure !== null) return keptInUse(asset.sha256, uses.unsure);
    try {
      const sinceMs =
        asset.linked === true
          ? Date.parse((await this.links.link(asset.sha256))?.linkedAt ?? '')
          : (await stat(this.files.file(asset))).mtimeMs;
      return keptByGrace(asset.sha256, sinceMs, now);
    } catch {
      // Not readable now: kept rather than removed.
      return keptInUse(asset.sha256);
    }
  }

  /**
   * Removes the temporary files a crash left behind that are at least `maxAgeMs` old (a day, as
   * {@link removeUnused} does).
   */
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
