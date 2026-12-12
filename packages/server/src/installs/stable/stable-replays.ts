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

/**
 * The cache entry of one file: the cached one when it can be trusted (with
 * `verify`, only while its size and modification time are unchanged),
 * otherwise read now. Null, with a warning, when the file cannot be read.
 */
async function entryOf(
  file: string,
  relPath: string,
  options: ReplaysOptions,
): Promise<{ entry: CachedReplay; readNow: boolean } | null> {
  try {
    const cached = options.cached.get(relPath);
    if (cached !== undefined && !options.verify) return { entry: cached, readNow: false };
    const { size, mtimeMs } = await stat(file);
    if (cached !== undefined && cached.size === size && cached.mtimeMs === mtimeMs) {
      return { entry: cached, readNow: false };
    }
    const read = await readReplay(file, path.posix.basename(relPath), options.maxReplayBytes);
    if (read.error !== undefined && !read.otherMode) throw read.error;
    return {
      entry: { size, mtimeMs, id: read.id, info: read.info, otherMode: read.otherMode },
      readNow: true,
    };
  } catch (error) {
    options.warn(`The replay "${relPath}" could not be read and was left out.`, error);
    return null;
  }
}

/**
 * Lists the replays of `relPaths`, reading the files the cache does not
 * know, or (with `verify`) whose size or modification time changed. Replays
 * of other modes are remembered as such; files that cannot be read are not
 * (stable may still be writing them), so they are tried again next time.
 */
export async function indexReplays(options: ReplaysOptions): Promise<ReplaysResult> {
  const { root, relPaths, signal, onProgress } = options;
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
  for (const [done, relPath] of relPaths.entries()) {
    signal?.throwIfAborted();
    // A name that is not safe on every platform (`aux.osr`, say) could be
    // neither cached nor served: it counts as unreadable.
    const found = isReplayRelPath(relPath)
      ? await entryOf(path.join(root, ...relPath.split('/')), relPath, options)
      : null;
    onProgress({ phase: 'replays', done: done + 1, total: relPaths.length });
    if (found === null) {
      counts.unreadable++;
      continue;
    }
    const { entry } = found;
    if (found.readNow) counts.readNow++;
    files.set(relPath, entry);
    if (entry.id === null || entry.info === null) counts.otherModes++;
    else if (byId.has(entry.id)) counts.duplicates++;
    else byId.set(entry.id, { id: entry.id, relPath, info: entry.info });
  }
  const replays = [...byId.values()].sort(
    (a, b) => b.info.timestamp - a.info.timestamp || compareCodeUnits(a.id, b.id),
  );
  return { replays, files, counts };
}
