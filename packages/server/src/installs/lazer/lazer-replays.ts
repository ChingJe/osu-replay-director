/**
 * The headers of osu!lazer's replay files, cached by content hash in
 * `replays.json`: a file in lazer's `files/` never changes (its name is its
 * hash), so a header read once stays valid for as long as the file exists.
 */

import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { readOsrHeader } from '@ord/core';
import { writeFileAtomic } from '../../fs/atomic-write.ts';
import { readReplayFile } from '../../model/replay-file.ts';
import { isRecord } from '../../fs/json-guards.ts';
import { describeReplay, storedReplayFromJson } from '../../model/replays.ts';
import type { StoredReplay } from '../../model/replays.ts';
import { readInOrder } from '../ordered-reads.ts';
import type { ProgressListener } from '../scan-progress.ts';
import { isSha256Hex, lazerFilePath, lazerReplayId } from './lazer-index.ts';
import type { LazerScore } from './lazer-index.ts';

/** Bump whenever the shape or the meaning of the cache changes. */
const CACHE_FORMAT = 1;

/** The cache of replay headers inside lazer's cache folder. */
const LAZER_REPLAYS_FILE = 'replays.json';

/** Lazer's replays by id: the file's hash and what its header says. */
export type LazerReplays = Map<string, { hash: string; info: StoredReplay }>;

/** The cached headers by file hash; empty when the cache is missing or malformed. */
async function readCache(file: string): Promise<Map<string, StoredReplay>> {
  const cached = new Map<string, StoredReplay>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, 'utf-8'));
  } catch {
    return cached;
  }
  if (!isRecord(parsed) || parsed.format !== CACHE_FORMAT || !isRecord(parsed.replays)) {
    return cached;
  }
  for (const [hash, value] of Object.entries(parsed.replays)) {
    const info = storedReplayFromJson(value);
    if (!isSha256Hex(hash) || info === null) return new Map();
    cached.set(hash, info);
  }
  return cached;
}

export interface LazerReplaysOptions {
  /** lazer's data folder. Only read. */
  root: string;
  scores: readonly LazerScore[];
  /** lazer's cache folder, which holds `replays.json`. */
  cacheDir: string;
  /** Only use the cache (at start-up, before lazer was checked): no file is read. */
  cacheOnly?: boolean;
  maxReplayBytes: number;
  signal?: AbortSignal | undefined;
  onProgress?: ProgressListener;
  warn: (message: string, error?: unknown) => void;
  /**
   * The hashes of the files already reported as unreadable: they are not
   * reported again (a file lazer cannot read either would fill the log at
   * every check). New ones are added, and one that reads now is removed (it
   * is reported again if it fails again later).
   */
  reported?: Set<string>;
  /** Files read at once at most; for tests (default: {@link READ_CONCURRENCY}). */
  readConcurrency?: number;
}

/** What one score's replay header came from, or why there is none. */
type HeaderRead =
  | { kind: 'cached' | 'read'; info: StoredReplay }
  /** Not cached, and `cacheOnly` reads no file. */
  | { kind: 'notCached' }
  | { kind: 'unreadable'; error: unknown };

/**
 * The header of one score's replay: from the cache, or read from lazer's
 * file. Reports nothing itself (files are read several at once, and warnings
 * must come in score order): a file that cannot be read is returned with its
 * error.
 */
async function headerOf(
  score: LazerScore,
  cached: ReadonlyMap<string, StoredReplay>,
  options: LazerReplaysOptions,
): Promise<HeaderRead> {
  const info = cached.get(score.hash);
  if (info !== undefined) return { kind: 'cached', info };
  if (options.cacheOnly) return { kind: 'notCached' };
  try {
    const bytes = await readReplayFile(
      lazerFilePath(options.root, score.hash),
      options.maxReplayBytes,
    );
    return { kind: 'read', info: describeReplay(readOsrHeader(bytes), score.fileName) };
  } catch (error) {
    return { kind: 'unreadable', error };
  }
}

/**
 * The replays of `scores` with their headers: from the cache, or read from
 * lazer's files (and then cached). A file that cannot be read is left out
 * with a warning and tried again next time; `unreadable` counts those (and,
 * with `cacheOnly`, the headers not cached yet).
 */
export async function readLazerReplays(
  options: LazerReplaysOptions,
): Promise<{ replays: LazerReplays; unreadable: number }> {
  const { scores, signal, onProgress } = options;
  const cacheFile = path.join(options.cacheDir, LAZER_REPLAYS_FILE);
  const cached = await readCache(cacheFile);
  const replays: LazerReplays = new Map();
  const kept: Record<string, StoredReplay> = {};
  let readNow = 0;
  let unreadable = 0;
  onProgress?.({ phase: 'replays', done: 0, total: scores.length });
  await readInOrder(
    scores,
    (score) => headerOf(score, cached, options),
    (found, score, done) => {
      if (found.kind === 'read') readNow++;
      else if (found.kind === 'unreadable' && !options.reported?.has(score.hash)) {
        options.reported?.add(score.hash);
        options.warn(
          `The lazer replay "${score.fileName}" could not be read and was left out.`,
          found.error,
        );
      }
      onProgress?.({ phase: 'replays', done: done + 1, total: scores.length });
      if (found.kind !== 'cached' && found.kind !== 'read') {
        unreadable++;
        return;
      }
      options.reported?.delete(score.hash);
      let { info } = found;
      // The header names the beatmap; lazer's link is the fallback for one that does not.
      if (info.beatmapMd5 === null && score.beatmapMd5 !== null) {
        info = { ...info, beatmapMd5: score.beatmapMd5 };
      }
      kept[score.hash] = info;
      replays.set(lazerReplayId(score.hash), { hash: score.hash, info });
    },
    { signal, concurrency: options.readConcurrency },
  );
  // Only rewritten when something new was read or old entries are gone.
  if (!options.cacheOnly && (readNow > 0 || Object.keys(kept).length !== cached.size)) {
    try {
      await mkdir(options.cacheDir, { recursive: true });
      await writeFileAtomic(cacheFile, JSON.stringify({ format: CACHE_FORMAT, replays: kept }));
    } catch (error) {
      options.warn('The lazer replay headers could not be cached.', error);
    }
  }
  return { replays, unreadable };
}
