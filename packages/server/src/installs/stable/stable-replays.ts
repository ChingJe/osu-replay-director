/**
 * The replays of a stable installation: `Data/r/*.osr` (stable saves every
 * local score's replay there) and `Replays/*.osr` (replays the player
 * exported). Each is identified by its contents, like an imported replay, so
 * the same replay in both folders (or imported as well) is one replay.
 *
 * Stable's `scores.db` is not read: each of its scores only repeats the
 * header of a replay in `Data/r`, and a score without its replay file cannot
 * be played.
 */

import { stat } from 'node:fs/promises';
import path from 'node:path';
import { ReplayParseError, readOsrHeader } from '@ord/core';
import { readReplayFile } from '../../model/replay-file.ts';
import { describeReplay, replayIdOf } from '../../model/replays.ts';
import type { StoredReplay } from '../../model/replays.ts';
import { compareCodeUnits } from '../../ordering.ts';
import { readInOrder } from '../ordered-reads.ts';
import type { ProgressListener } from '../scan-progress.ts';
import { isReplayRelPath } from './replay-paths.ts';
import type { CachedReplay } from './stable-cache.ts';

/** A replay ready to list. */
export interface FoundReplay {
  id: string;
  /** `/`-separated, relative to the stable folder. */
  relPath: string;
  info: StoredReplay;
}

export interface ReplaysResult {
  /** Newest first; one per id (the first file in path order when several hold the same replay). */
  replays: FoundReplay[];
  /** What to cache, by relative path: every `.osr` file, readable or not. */
  files: Map<string, CachedReplay>;
  counts: {
    /** `.osr` files found. */
    files: number;
    /** Files read now (the rest came from the cache). */
    readNow: number;
    /** Files holding the same replay as an earlier one. */
    duplicates: number;
    /** Replays of other game modes. */
    otherModes: number;
    /** Files that could not be read or are not replays. */
    unreadable: number;
  };
}

export interface ReplaysOptions {
  root: string;
  /** The `.osr` files, `/`-separated paths relative to `root`, in sort order. */
  relPaths: readonly string[];
  cached: ReadonlyMap<string, CachedReplay>;
  /** Compare every cached file's size and modification time (otherwise a known name is trusted). */
  verify: boolean;
  maxReplayBytes: number;
  signal?: AbortSignal | undefined;
  onProgress: ProgressListener;
  warn: (message: string, error?: unknown) => void;
  /** Reads in flight at most; for tests (default: {@link READ_CONCURRENCY}). */
  readConcurrency?: number;
}

/** Reads one replay file: its id and header, or nulls when it is not a readable osu!standard replay. */
async function readReplay(
  file: string,
  fileName: string,
  maxBytes: number,
): Promise<Pick<CachedReplay, 'id' | 'info' | 'otherMode'> & { error?: unknown }> {
  try {
    const bytes = await readReplayFile(file, maxBytes);
    return {
      id: replayIdOf(bytes),
      info: describeReplay(readOsrHeader(bytes), fileName),
      otherMode: false,
    };
  } catch (error) {
    const otherMode = error instanceof ReplayParseError && error.code === 'unsupportedMode';
    return { id: null, info: null, otherMode, error };
  }
}

/** What reading one file found: its cache entry, or why it is left out. */
type ReplayRead =
  | { kind: 'entry'; entry: CachedReplay; readNow: boolean }
  /** A name that is not safe on every platform: neither cached nor served, and not reported. */
  | { kind: 'unsafeName' }
  | { kind: 'unreadable'; error: unknown };

/**
 * The cache entry of one file: the cached one when it can be trusted (with
 * `verify`, only while its size and modification time are unchanged),
 * otherwise read now. Reports nothing itself (reads run several at once, and
 * warnings must come in path order): a file that cannot be read is returned
 * as `unreadable` with its error.
 */
async function entryOf(relPath: string, options: ReplaysOptions): Promise<ReplayRead> {
  // A name that is not safe on every platform (`aux.osr`, say) could be
  // neither cached nor served: it counts as unreadable.
  if (!isReplayRelPath(relPath)) return { kind: 'unsafeName' };
  const file = path.join(options.root, ...relPath.split('/'));
  try {
    const cached = options.cached.get(relPath);
    if (cached !== undefined && !options.verify) {
      return { kind: 'entry', entry: cached, readNow: false };
    }
    const { size, mtimeMs } = await stat(file);
    if (cached !== undefined && cached.size === size && cached.mtimeMs === mtimeMs) {
      return { kind: 'entry', entry: cached, readNow: false };
    }
    const read = await readReplay(file, path.posix.basename(relPath), options.maxReplayBytes);
    if (read.error !== undefined && !read.otherMode) throw read.error;
    return {
      kind: 'entry',
      entry: { size, mtimeMs, id: read.id, info: read.info, otherMode: read.otherMode },
      readNow: true,
    };
  } catch (error) {
    return { kind: 'unreadable', error };
  }
}

/**
 * Lists the replays of `relPaths`, reading the files the cache does not
 * know, or (with `verify`) whose size or modification time changed. Replays
 * of other modes are remembered as such; files that cannot be read are not
 * (stable may still be writing them), so they are tried again next time.
 */
export async function indexReplays(options: ReplaysOptions): Promise<ReplaysResult> {
  const { relPaths, signal, onProgress } = options;
  const counts: ReplaysResult['counts'] = {
    files: relPaths.length,
    readNow: 0,
    duplicates: 0,
    otherModes: 0,
    unreadable: 0,
  };
  const files = new Map<string, CachedReplay>();
  const byId = new Map<string, FoundReplay>();
  onProgress({ phase: 'replays', done: 0, total: relPaths.length });
  await readInOrder(
    relPaths,
    (relPath) => entryOf(relPath, options),
    (found, relPath, done) => {
      if (found.kind === 'unreadable') {
        options.warn(`The replay "${relPath}" could not be read and was left out.`, found.error);
      }
      onProgress({ phase: 'replays', done: done + 1, total: relPaths.length });
      if (found.kind !== 'entry') {
        counts.unreadable++;
        return;
      }
      const { entry } = found;
      if (found.readNow) counts.readNow++;
      files.set(relPath, entry);
      if (entry.id === null || entry.info === null) counts.otherModes++;
      else if (byId.has(entry.id)) counts.duplicates++;
      else byId.set(entry.id, { id: entry.id, relPath, info: entry.info });
    },
    { signal, concurrency: options.readConcurrency },
  );
  const replays = [...byId.values()].sort(
    (a, b) => b.info.timestamp - a.info.timestamp || compareCodeUnits(a.id, b.id),
  );
  return { replays, files, counts };
}
