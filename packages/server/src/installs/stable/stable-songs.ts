/**
 * The beatmap sets of a stable installation: the folders of its Songs folder,
 * described by `osu!.db` where it lists them and by scanning the `.osu` files
 * of the others.
 *
 * Stable writes `osu!.db` when it exits, so beatmaps added while it runs are
 * not in it yet and folders deleted since may still be. The Songs folder is
 * therefore listed once (names only) to drop entries whose folder is gone and
 * to find the folders the database does not know.
 */

import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { foldName, isSafeSegment } from '@ord/core';
import type { DifficultyInfo } from '@ord/core';
import { buildFileIndex } from '../../model/file-index.ts';
import type { BeatmapSetMeta } from '../../model/songs.ts';
import { scanBeatmapSet } from '../../model/songs.ts';
import { compareCodeUnits } from '../../ordering.ts';
import { readInOrder } from '../ordered-reads.ts';
import { PARTIAL_INDEX_INTERVAL_MS } from '../scan-progress.ts';
import type { ProgressListener } from '../scan-progress.ts';
import type { OsuDbBeatmap } from './osu-db.ts';
import type { ScannedFolder, StableSet } from './stable-cache.ts';

/** How many of `osu!.db`'s folders are checked to tell whether the Songs folder is the right one. */
const SONGS_SAMPLE_SIZE = 20;

/** Groups `osu!.db`'s difficulties into sets by folder, in the order of the folders' names. */
export function setsFromOsuDb(beatmaps: readonly OsuDbBeatmap[]): StableSet[] {
  const byFolder = new Map<string, Map<string, DifficultyInfo>>();
  for (const beatmap of beatmaps) {
    let difficulties = byFolder.get(beatmap.folder);
    if (!difficulties) {
      difficulties = new Map();
      byFolder.set(beatmap.folder, difficulties);
    }
    // A file listed twice is one difficulty; the later entry is the newer one.
    difficulties.set(foldName(beatmap.osuFile), {
      filename: beatmap.osuFile,
      version: beatmap.version,
      title: beatmap.title,
      artist: beatmap.artist,
      creator: beatmap.creator,
      cs: beatmap.cs,
      ar: beatmap.ar,
      od: beatmap.od,
      hp: beatmap.hp,
      lengthMs: beatmap.totalTimeMs,
      objectCount: beatmap.objectCount,
      // The name from the .osu, matched case-insensitively when the file is fetched.
      audio: beatmap.audio === '' ? null : beatmap.audio,
      previewTime: beatmap.previewTime,
      // osu!.db does not know the background; players read it from the .osu.
      background: null,
      md5: beatmap.md5,
      bpm: beatmap.bpm,
      // Computed in the background and added when the list is made.
      starRating: null,
    });
  }
  return [...byFolder]
    .sort(([a], [b]) => compareCodeUnits(a, b))
    .map(([folder, difficulties]) => {
      const sorted = [...difficulties.values()].sort((a, b) =>
        compareCodeUnits(a.filename, b.filename),
      );
      const first = sorted[0]!;
      return {
        folder,
        meta: {
          title: first.title,
          artist: first.artist,
          creator: first.creator,
          difficulties: sorted,
          // Found from the folders' times by `addFolderDates`.
          dateAdded: null,
        },
      };
    });
}

/** How many folders are looked at at once for their times (the disk may be a slow network one). */
const STAT_CONCURRENCY = 8;

/**
 * Sets each set's `dateAdded` to the modification time of its folder in the Songs folder
 * (stable records no date added); null for a folder that is missing or cannot be read. For
 * the sets of an `osu!.db` read now: the cached ones keep the dates found then.
 */
export async function addFolderDates(
  sets: readonly StableSet[],
  songsPath: string,
  listing: SongsListing | null,
  signal?: AbortSignal,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < sets.length) {
      signal?.throwIfAborted();
      const set = sets[next++]!;
      const folder = listing?.find(set.folder) ?? null;
      let dateAdded: number | null = null;
      if (folder !== null) {
        try {
          dateAdded = (await stat(path.join(songsPath, folder))).mtimeMs;
        } catch {}
      }
      set.meta.dateAdded = dateAdded;
    }
  };
  await Promise.all(Array.from({ length: STAT_CONCURRENCY }, worker));
}

/** The folders of the Songs folder, found by exact or case-insensitive name. */
export class SongsListing {
  /** The folder names that can be served, in sort order (the first of names equal but for case). */
  readonly folders: readonly string[];
  /** Folders left out: names unsafe in `ord://` URLs, or equal to an earlier one but for case. */
  readonly skipped: number;
  private readonly exact: ReadonlySet<string>;
  private readonly folded: ReadonlyMap<string, string>;

  constructor(entries: readonly Dirent[]) {
    const names = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const folded = new Map<string, string>();
    let skipped = 0;
    for (const name of names) {
      const key = foldName(name);
      if (!isSafeSegment(name) || folded.has(key)) {
        skipped++;
        continue;
      }
      folded.set(key, name);
    }
    this.folders = [...folded.values()];
    this.exact = new Set(this.folders);
    this.folded = folded;
    this.skipped = skipped;
  }

  /** The folder `name` names on disk; null when there is none. */
  find(name: string): string | null {
    if (this.exact.has(name)) return name;
    return this.folded.get(foldName(name)) ?? null;
  }
}

/**
 * One set from two `osu!.db` folder names that are one folder on disk (they
 * differ only in case): the difficulties of both, sorted by file name, with
 * the set's title, artist and creator taken from the first, as for any set.
 *
 * `osu!.db` does not say which of the two names is current, so when both list
 * a file (in any case) the choice is only made stable: the entry of `second`,
 * the folder name that comes later in code-unit order (the order
 * {@link setsFromOsuDb} returns sets in), is kept.
 */
function mergeSets(first: BeatmapSetMeta, second: BeatmapSetMeta): BeatmapSetMeta {
  const byFile = new Map<string, DifficultyInfo>();
  for (const difficulty of [...first.difficulties, ...second.difficulties]) {
    byFile.set(foldName(difficulty.filename), difficulty);
  }
  const difficulties = [...byFile.values()].sort((a, b) =>
    compareCodeUnits(a.filename, b.filename),
  );
  const head = difficulties[0]!;
  const merged: BeatmapSetMeta = {
    title: head.title,
    artist: head.artist,
    creator: head.creator,
    difficulties,
    // One folder on disk, so one date (from the first, the one found first).
    dateAdded: first.dateAdded ?? second.dateAdded,
  };
  return merged;
}

/** Reads the Songs folder's listing; null when it cannot be read. */
export async function listSongs(songsPath: string): Promise<SongsListing | null> {
  try {
    return new SongsListing(await readdir(songsPath, { withFileTypes: true }));
  } catch {
    return null;
  }
}

/**
 * Whether the Songs folder looks wrong for `osu!.db`: more than half of up
 * to {@link SONGS_SAMPLE_SIZE} of its folders, spread evenly over the
 * database, are missing. Stable can keep its beatmaps elsewhere (a setting in
 * its configuration file, which is not read because it also holds account
 * data); then the user names the folder instead.
 */
export function songsFolderLooksWrong(sets: readonly StableSet[], listing: SongsListing): boolean {
  if (sets.length === 0) return false;
  const sampleSize = Math.min(SONGS_SAMPLE_SIZE, sets.length);
  let missing = 0;
  for (let i = 0; i < sampleSize; i++) {
    const set = sets[Math.floor((i * sets.length) / sampleSize)]!;
    if (listing.find(set.folder) === null) missing++;
  }
  return missing * 2 > sampleSize;
}

/** A beatmap set ready to list: the folder on disk and what it holds. */
export interface FoundSet {
  folder: string;
  meta: BeatmapSetMeta;
  /** Described by `osu!.db`, which names no backgrounds (they are read later); else scanned. */
  fromOsuDb: boolean;
}

export interface SongsResult {
  sets: FoundSet[];
  /** The scan results to cache, by folder: the folders `osu!.db` does not list. */
  scanned: Map<string, ScannedFolder>;
  counts: {
    /** Sets described by `osu!.db`. */
    fromOsuDb: number;
    /** `osu!.db` folders that are not in the Songs folder. */
    missingFolders: number;
    /** Folders not in `osu!.db` that were scanned now (the rest came from the cache). */
    scannedNow: number;
    /** Folders without an osu!standard difficulty. */
    withoutBeatmaps: number;
    /** Of those, folders whose `.osu` files are all in sub-folders (not supported). */
    nested: number;
    /** Folders that could not be read. */
    unreadable: number;
  };
}

export interface SongsOptions {
  songsPath: string;
  listing: SongsListing;
  /** The sets of `osu!.db`; null to scan every folder. */
  osuDbSets: readonly StableSet[] | null;
  /** Earlier scan results, reused while a folder's modification time is unchanged. */
  cached: ReadonlyMap<string, ScannedFolder>;
  signal?: AbortSignal | undefined;
  onProgress: ProgressListener;
  warn: (message: string, error?: unknown) => void;
  /**
   * Hears the sets found so far: once the sets of `osu!.db` are matched to the folders, then at
   * most every {@link PARTIAL_INDEX_INTERVAL_MS} while the other folders are scanned.
   */
  onSets?: (sets: readonly FoundSet[]) => void;
  /** The shortest time between two reports to `onSets`; for tests (default: {@link PARTIAL_INDEX_INTERVAL_MS}). */
  partialIntervalMs?: number;
  /** Folders read at once at most; for tests (default: {@link READ_CONCURRENCY}). */
  readConcurrency?: number;
}

/** Scans one folder that `osu!.db` does not list. */
async function scanFolder(dir: string, mtimeMs: number): Promise<ScannedFolder> {
  const files = await buildFileIndex(dir);
  const stored = await scanBeatmapSet(dir, files);
  const paths = Object.values(files).filter((file) => file.toLowerCase().endsWith('.osu'));
  const nested = paths.length > 0 && paths.every((file) => file.includes('/'));
  // stable records no date added: the folder's time stands in for it.
  const set = stored === null ? null : { ...stored.meta, dateAdded: mtimeMs };
  return { mtimeMs, set, nested };
}

/** What looking at one folder found: its scan result (cached or made now), or its error. */
type FolderRead =
  | { kind: 'scanned'; result: ScannedFolder; scannedNow: boolean }
  | { kind: 'unreadable'; error: unknown };

/**
 * Looks at one folder that `osu!.db` does not list: the cached result while
 * its modification time is unchanged, otherwise a scan now. Reports nothing
 * itself (folders are read several at once, and warnings must come in folder
 * order): a folder that cannot be read is returned with its error.
 */
async function readFolder(dir: string, cached: ScannedFolder | undefined): Promise<FolderRead> {
  try {
    const { mtimeMs } = await stat(dir);
    if (cached !== undefined && cached.mtimeMs === mtimeMs) {
      return { kind: 'scanned', result: cached, scannedNow: false };
    }
    return { kind: 'scanned', result: await scanFolder(dir, mtimeMs), scannedNow: true };
  } catch (error) {
    return { kind: 'unreadable', error };
  }
}

/**
 * Matches `osu!.db`'s sets to the Songs folder and scans the folders it does
 * not list (or every folder, without a database). Sets whose names differ
 * only in case end up in one folder and are merged.
 */
export async function indexSongs(options: SongsOptions): Promise<SongsResult> {
  const { songsPath, listing, cached, signal, onProgress, warn } = options;
  const partialIntervalMs = options.partialIntervalMs ?? PARTIAL_INDEX_INTERVAL_MS;
  const counts: SongsResult['counts'] = {
    fromOsuDb: 0,
    missingFolders: 0,
    scannedNow: 0,
    withoutBeatmaps: 0,
    nested: 0,
    unreadable: 0,
  };

  const fromDb = new Map<string, BeatmapSetMeta>();
  for (const set of options.osuDbSets ?? []) {
    const folder = listing.find(set.folder);
    if (folder === null) {
      // Deleted since stable wrote the database. A set in a nested folder (a name with a
      // separator) never matches a top-level folder either, so it is counted here too; its
      // parent folder is scanned below and reported as nested.
      counts.missingFolders++;
      continue;
    }
    const earlier = fromDb.get(folder);
    fromDb.set(folder, earlier ? mergeSets(earlier, set.meta) : set.meta);
  }
  counts.fromOsuDb = fromDb.size;

  const sets: FoundSet[] = [...fromDb].map(([folder, meta]) => ({ folder, meta, fromOsuDb: true }));
  const scanned = new Map<string, ScannedFolder>();
  const toScan = listing.folders.filter((folder) => !fromDb.has(folder));
  onProgress({ phase: 'songs', done: 0, total: toScan.length });
  let lastOffered = Number.NEGATIVE_INFINITY;
  const offerSets = (): void => {
    lastOffered = performance.now();
    if (sets.length > 0) options.onSets?.(sets);
  };
  offerSets();
  await readInOrder(
    toScan,
    (folder) => readFolder(path.join(songsPath, folder), cached.get(folder)),
    (found, folder, done) => {
      // Offered between folders, with the sets of the folders before this one.
      if (performance.now() - lastOffered >= partialIntervalMs) offerSets();
      if (found.kind === 'unreadable') {
        counts.unreadable++;
        warn(`The beatmap folder "${folder}" could not be read and was left out.`, found.error);
      } else {
        const { result } = found;
        if (found.scannedNow) counts.scannedNow++;
        scanned.set(folder, result);
        if (result.set === null) {
          counts.withoutBeatmaps++;
          if (result.nested) counts.nested++;
        } else {
          sets.push({ folder, meta: result.set, fromOsuDb: false });
        }
      }
      onProgress({ phase: 'songs', done: done + 1, total: toScan.length });
    },
    { signal, concurrency: options.readConcurrency },
  );
  return { sets, scanned, counts };
}
