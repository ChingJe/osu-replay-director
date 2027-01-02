// Reading a local osu! stable installation (its sets, skins and replays), cached between runs. The
// installation is only ever read: everything written goes to the cache folder.

import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { foldName, formatLibraryId, isSafeSegment } from '@ord/core';
import type {
  BeatmapSetInfo,
  BeatmapSetManifest,
  ReplayInfo,
  SkinInfo,
  SkinManifest,
} from '@ord/core';
import { isLockError, retryWhileLocked } from '../../fs/file-locks.ts';
import { DEFAULT_IMPORT_LIMITS } from '../../model/limits.ts';
import { buildFileIndex } from '../../model/file-index.ts';
import { IdMap } from '../../model/id-map.ts';
import type { BeatmapSetMeta } from '../../model/songs.ts';
import { compareCodeUnits } from '../../ordering.ts';
import { scanSkin } from '../../model/skins.ts';
import type { ProgressListener } from '../scan-progress.ts';
import { readBackgroundCache } from './stable-backgrounds.ts';
import type { BackgroundNames, BackgroundTask } from './stable-backgrounds.ts';
import { throttleProgress } from '../scan-progress.ts';
import { LATEST_KNOWN_OSU_DB_VERSION, OsuDbFormatError, parseOsuDb } from './osu-db.ts';
import type { StableCache, StableSet, StableSkin } from './stable-cache.ts';
import { readStableCache, stableCachePath, writeStableCache } from './stable-cache.ts';
import type { FoundReplay } from './stable-replays.ts';
import { indexReplays } from './stable-replays.ts';
import { indexSkins } from './stable-skins.ts';
import {
  addFolderDates,
  indexSongs,
  listSongs,
  onlineOffsetsFromOsuDb,
  setsFromOsuDb,
  songsFolderLooksWrong,
} from './stable-songs.ts';
import type { FoundSet, SongsResult } from './stable-songs.ts';

/** How often reading `osu!.db` is retried while stable holds it (it writes it when it exits). */
const BUSY_RETRIES = 3;
const BUSY_RETRY_DELAY_MS = 500;

export type StableProblem =
  /** `osu!.db` stayed locked; the sets are those of the cache (or of a scan of every folder). */
  | 'busy'
  /** The Songs folder is missing or does not match `osu!.db`; the user should name it. */
  | 'songsMissing';

export type OsuDbStatus =
  /** Parsed now. */
  | 'read'
  /** Unchanged since the cache was written; the cached sets were used. */
  | 'cached'
  /** There is none: every folder was scanned. */
  | 'missing'
  /** It could not be parsed (a version or layout this parser does not know, or damage): every folder was scanned. */
  | 'unsupported'
  /** It stayed locked or could not be read. */
  | 'busy'
  | 'unreadable';

export interface StableScanReport {
  osuDb: {
    status: OsuDbStatus;
    /** The header's version; null when the file was not read or is too short. */
    version: number | null;
    /** osu!standard difficulties with a usable MD5 (0 when the database was not parsed now). */
    beatmaps: number;
    /** osu!standard entries without a usable MD5. */
    invalidMd5: number;
  };
  songs: SongsResult['counts'] & { folders: number; skippedNames: number };
  skins: { count: number; readNow: number; skipped: number; unreadable: number };
  replays: {
    count: number;
    files: number;
    readNow: number;
    duplicates: number;
    otherModes: number;
    unreadable: number;
  };
  elapsedMs: number;
}

export interface StableScanResult {
  index: StableIndex;
  problem: StableProblem | null;
  report: StableScanReport;
  /** The cached background names (see `stable-backgrounds.ts`), which the index lists. */
  backgrounds: BackgroundNames;
}

export interface StableScanOptions {
  root: string;
  /** The Songs folder, when the user named one; default: `Songs` in the stable folder. */
  songsPath?: string | null | undefined;
  cacheDir: string;
  /**
   * Re-read everything instead of trusting the cache for what looks
   * unchanged: `osu!.db`, every `skin.ini`, and replay files whose size or
   * time changed. Beatmap folders are always compared by time.
   */
  force?: boolean;
  /** Cancels the scan: it then rejects with the signal's reason and writes no cache. */
  signal?: AbortSignal;
  /** Hears the progress, at most every 100 ms (and at each phase's start and end). */
  onProgress?: ProgressListener;
  /** Hears problems with single files; the messages may name files of this machine. */
  warn?: (message: string, error?: unknown) => void;
  /**
   * Hears an index of the beatmap sets found so far (no skins or replays yet), before the scan
   * ends: the sets are known long before the replays have been read. Offered at a bounded rate
   * (see `PARTIAL_INDEX_INTERVAL_MS`).
   */
  onPartial?: (index: StableIndex) => void;
  busyRetryDelayMs?: number;
  partialIntervalMs?: number;
  maxReplayBytes?: number;
}

/** The entry of `entries` named `name` in any case; exact spelling first. */
function findEntry(entries: readonly Dirent[], name: string): Dirent | undefined {
  return (
    entries.find((entry) => entry.name === name) ??
    entries.find((entry) => foldName(entry.name) === foldName(name))
  );
}

async function listEntries(dir: string): Promise<Dirent[]> {
  try {
    return (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      compareCodeUnits(a.name, b.name),
    );
  } catch {
    return [];
  }
}

function readWithRetry(file: string, delayMs: number, signal?: AbortSignal): Promise<Buffer> {
  return retryWhileLocked(() => readFile(file, signal ? { signal } : {}), {
    delaysMs: Array<number>(BUSY_RETRIES).fill(delayMs),
    signal,
  });
}

interface OsuDbOutcome {
  sets: StableSet[] | null;
  onlineOffsets: Map<string, number>;
  record: StableCache['osuDb'];
  report: StableScanReport['osuDb'];
}

/** The sets of `osu!.db` (null to scan every folder), from the cache while the file is unchanged. */
async function readOsuDb(
  file: string | null,
  cache: StableCache | null,
  options: StableScanOptions,
  warn: (message: string, error?: unknown) => void,
): Promise<OsuDbOutcome> {
  const report = (status: OsuDbStatus, version: number | null = null) => ({
    status,
    version,
    beatmaps: 0,
    invalidMd5: 0,
  });
  const nothing = { sets: null, onlineOffsets: new Map<string, number>(), record: null };
  if (file === null) return { ...nothing, report: report('missing') };
  const delay = options.busyRetryDelayMs ?? BUSY_RETRY_DELAY_MS;
  const cachedOutcome = (status: OsuDbStatus): OsuDbOutcome =>
    cache?.osuDb
      ? {
          sets: cache.sets,
          onlineOffsets: cache.onlineOffsets,
          record: cache.osuDb,
          report: report(status, cache.osuDb.version),
        }
      : { ...nothing, report: report(status) };
  let bytes: Buffer;
  let info: { size: number; mtimeMs: number };
  try {
    info = await stat(file);
    const known = cache?.osuDb;
    if (!options.force && known && known.size === info.size && known.mtimeMs === info.mtimeMs) {
      return cachedOutcome('cached');
    }
    bytes = await readWithRetry(file, delay, options.signal);
  } catch (error) {
    options.signal?.throwIfAborted();
    if (isLockError(error)) {
      warn('osu!.db stayed locked; the previous index is used.', error);
      return cachedOutcome('busy');
    }
    warn('osu!.db could not be read; every beatmap folder is scanned instead.', error);
    return { ...nothing, report: report('unreadable') };
  }
  try {
    const db = parseOsuDb(bytes);
    if (db.version > LATEST_KNOWN_OSU_DB_VERSION) {
      warn(
        `osu!.db has the version ${db.version}, newer than any known; it was read as the latest.`,
      );
    }
    return {
      sets: setsFromOsuDb(db.beatmaps),
      onlineOffsets: onlineOffsetsFromOsuDb(db.beatmaps),
      record: { size: info.size, mtimeMs: info.mtimeMs, version: db.version },
      report: {
        status: 'read',
        version: db.version,
        beatmaps: db.beatmaps.length,
        invalidMd5: db.invalidMd5Count,
      },
    };
  } catch (error) {
    if (!(error instanceof OsuDbFormatError)) throw error;
    warn(
      `osu!.db (version ${error.version ?? 'unknown'}) could not be parsed; ` +
        'every beatmap folder is scanned instead.',
      error,
    );
    return { ...nothing, report: report('unsupported', error.version) };
  }
}

/**
 * The `.osr` files of `Data/r` and `Replays`, as `/`-separated paths relative to the stable folder.
 * `Data/r` holds the replay of every local score; `Replays` those the player exported. A score
 * without its replay file cannot be played.
 */
async function replayFiles(root: string, rootEntries: readonly Dirent[]): Promise<string[]> {
  const folders: string[][] = [];
  const data = findEntry(rootEntries, 'Data');
  if (data?.isDirectory()) {
    const r = findEntry(await listEntries(path.join(root, data.name)), 'r');
    if (r?.isDirectory()) folders.push([data.name, r.name]);
  }
  const replays = findEntry(rootEntries, 'Replays');
  if (replays?.isDirectory()) folders.push([replays.name]);
  const relPaths: string[] = [];
  for (const folder of folders) {
    for (const entry of await listEntries(path.join(root, ...folder))) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.osr')) {
        relPaths.push([...folder, entry.name].join('/'));
      }
    }
  }
  return relPaths;
}

/**
 * Scans the stable installation at `options.root`, reusing and updating the cache for what has not
 * changed. Sets come from `osu!.db` for the folders it lists and from scanning the others; single
 * unreadable folders and files are left out (and passed to `warn`), never failing the scan.
 */
export async function scanStable(options: StableScanOptions): Promise<StableScanResult> {
  const started = performance.now();
  const { root, signal } = options;
  const warn = options.warn ?? (() => {});
  const onProgress = throttleProgress(options.onProgress ?? (() => {}));
  const rootEntries = await listEntries(root);
  const songsName = findEntry(rootEntries, 'Songs')?.name ?? 'Songs';
  const songsPath = options.songsPath ?? path.join(root, songsName);
  const cache = await readStableCache(options.cacheDir, root, songsPath);
  const skinsPath = path.join(root, findEntry(rootEntries, 'Skins')?.name ?? 'Skins');
  const backgrounds = await readBackgroundCache(options.cacheDir);

  onProgress({ phase: 'osuDb', done: 0, total: 1 });
  const dbEntry = findEntry(rootEntries, 'osu!.db');
  const osuDb = await readOsuDb(
    dbEntry?.isFile() ? path.join(root, dbEntry.name) : null,
    cache,
    options,
    warn,
  );
  onProgress({ phase: 'osuDb', done: 1, total: 1 });
  signal?.throwIfAborted();

  let problem: StableProblem | null = osuDb.report.status === 'busy' ? 'busy' : null;
  const listing = await listSongs(songsPath);
  if (osuDb.report.status === 'read' && osuDb.sets) {
    await addFolderDates(osuDb.sets, songsPath, listing, signal);
  }
  let songs: SongsResult = {
    sets: [],
    scanned: new Map(),
    counts: {
      fromOsuDb: 0,
      missingFolders: 0,
      scannedNow: 0,
      withoutBeatmaps: 0,
      nested: 0,
      unreadable: 0,
    },
  };
  if (listing === null || (osuDb.sets && songsFolderLooksWrong(osuDb.sets, listing))) {
    problem = 'songsMissing';
  } else {
    songs = await indexSongs({
      songsPath,
      listing,
      osuDbSets: osuDb.sets,
      cached: cache?.songsScan ?? new Map(),
      signal,
      onProgress,
      warn,
      ...(options.partialIntervalMs === undefined
        ? {}
        : { partialIntervalMs: options.partialIntervalMs }),
      onSets: (found) => {
        options.onPartial?.(
          new StableIndex({
            root,
            songsPath,
            skinsPath,
            sets: found,
            onlineOffsets: osuDb.onlineOffsets,
            skins: [],
            replays: [],
            backgrounds,
          }),
        );
      },
    });
  }

  const skins = await indexSkins({
    skinsPath,
    cached: cache?.skins ?? [],
    force: options.force ?? false,
    signal,
    onProgress,
    warn,
  });

  const replays = await indexReplays({
    root,
    relPaths: await replayFiles(root, rootEntries),
    cached: cache?.replays ?? new Map(),
    verify: options.force ?? false,
    maxReplayBytes: options.maxReplayBytes ?? DEFAULT_IMPORT_LIMITS.maxReplayBytes,
    signal,
    onProgress,
    warn,
  });
  signal?.throwIfAborted();

  try {
    await writeStableCache(options.cacheDir, {
      root,
      songsPath,
      osuDb: osuDb.record,
      sets: osuDb.sets ?? [],
      onlineOffsets: osuDb.onlineOffsets,
      skins: skins.skins,
      // With the Songs folder missing nothing was scanned: keep the earlier scans for when
      // it is back.
      songsScan: problem === 'songsMissing' ? (cache?.songsScan ?? new Map()) : songs.scanned,
      replays: replays.files,
    });
  } catch (error) {
    warn('The index of osu! stable could not be cached; it is rebuilt on the next scan.', error);
  }

  const index = new StableIndex({
    root,
    songsPath,
    skinsPath,
    sets: songs.sets,
    onlineOffsets: osuDb.onlineOffsets,
    skins: skins.skins,
    heldSkins: skins.held,
    replays: replays.replays,
    backgrounds,
  });
  return {
    index,
    backgrounds,
    problem,
    report: {
      osuDb: osuDb.report,
      songs: {
        ...songs.counts,
        folders: listing?.folders.length ?? 0,
        skippedNames: listing?.skipped ?? 0,
      },
      skins: { count: skins.skins.length, ...skins.counts },
      replays: { count: replays.replays.length, ...replays.counts },
      elapsedMs: Math.round(performance.now() - started),
    },
  };
}

/**
 * The index of the last scan of `options.root` from the cache alone, to list while the scan runs;
 * null without a cache of this folder. Only the folder names at the top of the stable folder and of
 * Songs are read (to find Songs and Skins as the scan does, and to leave out deleted sets).
 */
export async function cachedStableIndex(
  options: Pick<StableScanOptions, 'root' | 'songsPath' | 'cacheDir'>,
): Promise<{ index: StableIndex; scannedAt: number } | null> {
  const { root } = options;
  const rootEntries = await listEntries(root);
  const songsPath =
    options.songsPath ?? path.join(root, findEntry(rootEntries, 'Songs')?.name ?? 'Songs');
  const cache = await readStableCache(options.cacheDir, root, songsPath);
  if (cache === null) return null;
  const listing = await listSongs(songsPath);
  const sets = new Map<string, FoundSet>();
  const candidates: (StableSet & { fromOsuDb: boolean })[] = cache.sets.map((set) => ({
    ...set,
    fromOsuDb: true,
  }));
  for (const [folder, scanned] of cache.songsScan) {
    if (scanned.set !== null) candidates.push({ folder, meta: scanned.set, fromOsuDb: false });
  }
  for (const { folder, meta, fromOsuDb } of candidates) {
    const onDisk = listing?.find(folder) ?? null;
    if (onDisk !== null && !sets.has(onDisk)) {
      sets.set(onDisk, { folder: onDisk, meta, fromOsuDb });
    }
  }
  const replays = new Map<string, FoundReplay>();
  for (const [relPath, cached] of cache.replays) {
    if (cached.id !== null && cached.info !== null && !replays.has(cached.id)) {
      replays.set(cached.id, { id: cached.id, relPath, info: cached.info });
    }
  }
  let scannedAt = Date.now();
  try {
    scannedAt = (await stat(stableCachePath(options.cacheDir))).mtimeMs;
  } catch {}
  const index = new StableIndex({
    root,
    songsPath,
    backgrounds: await readBackgroundCache(options.cacheDir),
    skinsPath: path.join(root, findEntry(rootEntries, 'Skins')?.name ?? 'Skins'),
    sets: [...sets.values()],
    onlineOffsets: cache.onlineOffsets,
    skins: cache.skins,
    replays: [...replays.values()].sort(
      (a, b) => b.info.timestamp - a.info.timestamp || compareCodeUnits(a.id, b.id),
    ),
  });
  return { index, scannedAt };
}

export interface StableIndexContents {
  root: string;
  songsPath: string;
  skinsPath: string;
  sets: readonly FoundSet[];
  /** By difficulty MD5; a difficulty without one is not in it. */
  onlineOffsets: ReadonlyMap<string, number>;
  skins: readonly StableSkin[];
  replays: readonly FoundReplay[];
  /** See `SourceItems.heldSkins`; absent when the Skins folder was not read now. */
  heldSkins?: ReadonlySet<string> | null;
  /** Background names by `.osu` MD5, for the difficulties whose own is not known. */
  backgrounds?: ReadonlyMap<string, string | null>;
}

function stableId(id: string): string {
  return formatLibraryId({ source: 'stable', id });
}

/**
 * What a scan found, ready to list and to look up. Ids passed in are the part of a library id after
 * `stable:` (a folder name, compared like file names on Windows; a replay's id); ids handed out are
 * whole library ids.
 */
export class StableIndex {
  readonly root: string;
  readonly songsPath: string;
  readonly skinsPath: string;
  readonly heldSkins: ReadonlySet<string> | null;
  /** See `StableIndexContents.onlineOffsets`. */
  readonly onlineOffsets: ReadonlyMap<string, number>;
  private readonly sets = new IdMap<BeatmapSetMeta>();
  /** The sets described by `osu!.db` (see `FoundSet.fromOsuDb`), by folder. */
  private readonly osuDbSets = new IdMap<true>();
  private readonly skins = new IdMap<StableSkin>();
  private readonly replays = new Map<string, FoundReplay>();
  /** Background names by `.osu` MD5 (see `stable-backgrounds.ts`). */
  private readonly backgrounds: Map<string, string | null>;

  constructor(contents: StableIndexContents) {
    this.root = contents.root;
    this.songsPath = contents.songsPath;
    this.skinsPath = contents.skinsPath;
    this.heldSkins = contents.heldSkins ?? null;
    this.onlineOffsets = contents.onlineOffsets;
    this.backgrounds = new Map(contents.backgrounds ?? []);
    for (const set of contents.sets) {
      this.sets.set(set.folder, set.meta);
      if (set.fromOsuDb) this.osuDbSets.set(set.folder, true);
    }
    for (const skin of contents.skins) this.skins.set(skin.folder, skin);
    for (const replay of contents.replays) this.replays.set(replay.id, replay);
  }

  get counts(): { beatmapSets: number; beatmaps: number; skins: number; replays: number } {
    let beatmaps = 0;
    for (const [, meta] of this.sets) beatmaps += meta.difficulties.length;
    return {
      beatmapSets: [...this.sets].length,
      beatmaps,
      skins: [...this.skins].length,
      replays: this.replays.size,
    };
  }

  /**
   * Sorted by title, then id. The difficulties described by `osu!.db` (which names no
   * background) get the background read from their `.osu` files, once known.
   */
  listBeatmapSets(): BeatmapSetInfo[] {
    return [...this.sets]
      .map(([folder, meta]) => ({
        id: stableId(folder),
        ...meta,
        difficulties: this.osuDbSets.has(folder)
          ? meta.difficulties.map((difficulty) => ({
              ...difficulty,
              background: this.backgrounds.get(difficulty.md5) ?? null,
            }))
          : meta.difficulties,
      }))
      .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  }

  /**
   * The difficulties described by `osu!.db` whose background is not in `known` (one per MD5),
   * to read from their `.osu` files.
   */
  backgroundTasks(known: ReadonlyMap<string, string | null>): BackgroundTask[] {
    const tasks = new Map<string, BackgroundTask>();
    for (const [folder, meta] of this.sets) {
      if (!this.osuDbSets.has(folder)) continue;
      for (const difficulty of meta.difficulties) {
        const { md5 } = difficulty;
        if (known.has(md5) || tasks.has(md5)) continue;
        // osu!.db is not trusted to name a file inside the set's folder (`..`, `CON`).
        if (!difficulty.filename.split(/[\\/]/).every(isSafeSegment)) continue;
        tasks.set(md5, {
          md5,
          folder: path.join(this.songsPath, folder),
          osuFile: difficulty.filename,
        });
      }
    }
    return [...tasks.values()];
  }

  addBackgrounds(names: ReadonlyMap<string, string | null>): void {
    for (const [md5, name] of names) this.backgrounds.set(md5, name);
  }

  /** Sorted by name, then id. */
  listSkins(): SkinInfo[] {
    return [...this.skins]
      .map(([folder, skin]) => ({
        id: stableId(folder),
        name: skin.name,
        author: skin.author,
        builtin: false,
        readOnly: true,
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  /** Newest first; only those of the difficulty with MD5 `beatmapMd5` when it is given. */
  listReplays(beatmapMd5?: string): ReplayInfo[] {
    const wanted = beatmapMd5?.toLowerCase();
    return [...this.replays.values()]
      .filter((replay) => wanted === undefined || replay.info.beatmapMd5 === wanted)
      .map((replay) => ({ id: stableId(replay.id), ...replay.info }));
  }

  /** The folder of the set `folder` (in any case); null when there is no such set. */
  beatmapSetFolder(folder: string): string | null {
    const entry = this.sets.entry(folder);
    return entry ? path.join(this.songsPath, entry.id) : null;
  }

  /** The folder of the skin `folder` (in any case); null when there is no such skin. */
  skinFolder(folder: string): string | null {
    const entry = this.skins.entry(folder);
    return entry ? path.join(this.skinsPath, entry.id) : null;
  }

  /** The file of the replay `id`; null when there is no such replay. */
  replayFile(id: string): string | null {
    const relPath = this.replayRelPath(id);
    return relPath === null ? null : path.join(this.root, ...relPath.split('/'));
  }

  /** The `/`-separated path of the replay `id`'s file relative to the stable folder; null when there is no such replay. */
  replayRelPath(id: string): string | null {
    return this.replays.get(id)?.relPath ?? null;
  }

  /** The files of the set `folder`, indexed now; null when there is no such set. */
  async beatmapSetManifest(folder: string): Promise<BeatmapSetManifest | null> {
    const entry = this.sets.entry(folder);
    if (!entry) return null;
    return {
      id: stableId(entry.id),
      files: await buildFileIndex(path.join(this.songsPath, entry.id)),
    };
  }

  difficultyMd5s(folder: string): string[] {
    return this.sets.get(folder)?.difficulties.map(({ md5 }) => md5) ?? [];
  }

  /** The skin `folder`'s files and `skin.ini`, read now; null when there is no such skin. */
  async skinManifest(folder: string): Promise<SkinManifest | null> {
    const entry = this.skins.entry(folder);
    if (!entry) return null;
    return scanSkin(path.join(this.skinsPath, entry.id), stableId(entry.id));
  }
}
