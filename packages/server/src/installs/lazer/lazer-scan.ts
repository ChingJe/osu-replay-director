/**
 * Reading a local osu!lazer installation into a {@link LazerIndex}, cached
 * between runs in lazer's cache folder:
 *
 * - `lazer-index.ndjson`: the helper's index of the last copy of `client.realm`;
 * - `lazer-meta.json`: which `client.realm` (folder, size, time) it was read from;
 * - `replays.json`: the replay headers (see `lazer-replays.ts`).
 *
 * The database is read again (copied, then read by the helper) only when
 * `client.realm` changed since, or when asked to. lazer's folder is only
 * ever read.
 */

import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { LocalSourceProblem } from '@ord/core';
import { renameWithRetry, writeFileAtomic } from '../../fs/atomic-write.ts';
import type { HelperClient } from '../../helper/client.ts';
import { DEFAULT_IMPORT_LIMITS } from '../../model/limits.ts';
import type { RecordedSkin } from '../../model/skin-record.ts';
import { isFiniteNumber, isRecord, isString } from '../../fs/json-guards.ts';
import type { ProgressListener } from '../scan-progress.ts';
import { throttleProgress } from '../scan-progress.ts';
import { LazerIndex, readLazerIndexFile } from './lazer-index.ts';
import { readLazerReplays } from './lazer-replays.ts';
import { LAZER_INDEX_FILE, readLazerRealm } from './read-realm.ts';
import type { LazerRealmRead } from './read-realm.ts';

/** Bump whenever the shape or the meaning of the meta file changes. */
const META_FORMAT = 1;
const META_FILE = 'lazer-meta.json';
/** The index being made; it replaces the cached one when it is whole. */
const NEW_INDEX_FILE = 'lazer-index.new.ndjson';

/** lazer's cache folder inside the application's cache folder. */
export function lazerCacheDir(cacheDir: string): string {
  return path.join(cacheDir, 'local', 'lazer');
}

interface LazerMeta {
  root: string;
  realm: { size: number; mtimeMs: number };
  helperVersion: string;
  /** When the index was written (ms since 1970-01-01 UTC). */
  readAt: number;
}

async function readMeta(cacheDir: string): Promise<LazerMeta | null> {
  try {
    const value: unknown = JSON.parse(await readFile(path.join(cacheDir, META_FILE), 'utf-8'));
    if (!isRecord(value) || value.format !== META_FORMAT || !isRecord(value.realm)) return null;
    const { root, helperVersion, readAt } = value;
    const { size, mtimeMs } = value.realm;
    if (!isString(root) || !isString(helperVersion) || !isFiniteNumber(readAt)) return null;
    if (!isFiniteNumber(size) || !isFiniteNumber(mtimeMs)) return null;
    return { root, realm: { size, mtimeMs }, helperVersion, readAt };
  } catch {
    return null;
  }
}

function writeMeta(cacheDir: string, meta: LazerMeta): Promise<void> {
  const json = JSON.stringify({ format: META_FORMAT, ...meta });
  return writeFileAtomic(path.join(cacheDir, META_FILE), json);
}

/** Makes the index just read the cached one; when that fails, the one there (`before`) stays. */
async function replaceCached(
  cacheDir: string,
  before: LazerMeta | null,
  meta: LazerMeta,
): Promise<void> {
  // Cut short between the two files, neither may pass for the other's.
  await rm(path.join(cacheDir, META_FILE), { force: true });
  try {
    await renameWithRetry(
      path.join(cacheDir, NEW_INDEX_FILE),
      path.join(cacheDir, LAZER_INDEX_FILE),
    );
  } catch (error) {
    if (before !== null) await writeMeta(cacheDir, before);
    throw error;
  }
  await writeMeta(cacheDir, meta);
}

async function realmInfo(root: string): Promise<{ size: number; mtimeMs: number } | null> {
  try {
    const { size, mtimeMs } = await stat(path.join(root, 'client.realm'));
    return { size, mtimeMs };
  } catch {
    return null;
  }
}

export interface LazerScanOptions {
  /** lazer's data folder (see `detectLazer`). Only read. */
  root: string;
  /** lazer's cache folder ({@link lazerCacheDir}); the helper client's `cacheDir` or inside it. */
  cacheDir: string;
  /** Null when the application has no helper for this platform. */
  client: HelperClient | null;
  /** Read the database even when `client.realm` looks unchanged. */
  force?: boolean;
  signal?: AbortSignal;
  onProgress?: ProgressListener;
  /** Hears problems; the messages may name files of this machine. */
  warn?: (message: string, error?: unknown) => void;
  maxReplayBytes?: number;
  /**
   * The index of an earlier scan without a problem, to keep while
   * `client.realm` and the cached index are unchanged (the same `readAt`)
   * instead of parsing the index again. See `LazerScanResult.complete` for
   * when the caller should not pass it.
   */
  previous?: { index: LazerIndex; readAt: number } | null;
  /** See `LazerReplaysOptions.reported`. */
  reported?: Set<string>;
  /**
   * Hears the index without its replays as soon as the database's index is read: the beatmap
   * sets and skins are known long before the replay headers have been read.
   */
  onPartial?: (index: LazerIndex) => void;
}

export interface LazerScanResult {
  /** Null when there is nothing to list. */
  index: LazerIndex | null;
  /** Why the database was not read now (`index`, when there is one, is the cached one). */
  problem: LocalSourceProblem | null;
  /** When `index` was read from the database. */
  readAt: number | null;
  /**
   * Every replay header of `index` was read. When one was left out (a file
   * lazer was still writing, say), the index lists less than it could: the
   * caller should not keep passing it back as `previous` for good, so that
   * the left-out replays are tried again.
   */
  complete: boolean;
}

/** The problem a failed read is shown as. */
function problemOf(read: Exclude<LazerRealmRead, { status: 'ok' }>): LocalSourceProblem {
  switch (read.status) {
    case 'busy':
      return 'busy';
    case 'unsupported':
      return 'schemaUnsupported';
    case 'helperUnavailable':
      return 'helperMissing';
    default:
      return 'unreadable';
  }
}

async function indexFrom(
  options: LazerScanOptions,
  cacheOnly: boolean,
  warn: (message: string, error?: unknown) => void,
  onProgress?: ProgressListener,
  file = LAZER_INDEX_FILE,
): Promise<{ index: LazerIndex; helperVersion: string; complete: boolean }> {
  const contents = await readLazerIndexFile(path.join(options.cacheDir, file), options.signal);
  if (contents.skippedLines > 0) {
    warn(`${contents.skippedLines} entries of the lazer index were not understood and left out.`);
  }
  options.onPartial?.(new LazerIndex(options.root, contents, new Map()));
  const { replays, unreadable } = await readLazerReplays({
    root: options.root,
    scores: contents.scores,
    cacheDir: options.cacheDir,
    cacheOnly,
    maxReplayBytes: options.maxReplayBytes ?? DEFAULT_IMPORT_LIMITS.maxReplayBytes,
    signal: options.signal,
    warn,
    ...(onProgress ? { onProgress } : {}),
    ...(options.reported ? { reported: options.reported } : {}),
  });
  return {
    index: new LazerIndex(options.root, contents, replays),
    helperVersion: contents.helperVersion,
    complete: unreadable === 0,
  };
}

/**
 * The index of the last read of this installation, from the cache only (no
 * file of lazer's is read); null when there is none.
 */
export async function cachedLazerIndex(
  options: Pick<LazerScanOptions, 'root' | 'cacheDir' | 'warn' | 'signal'>,
): Promise<{ index: LazerIndex; readAt: number } | null> {
  const meta = await readMeta(options.cacheDir);
  if (meta === null || meta.root !== options.root) return null;
  try {
    const { index } = await indexFrom(
      { ...options, client: null },
      true,
      options.warn ?? (() => {}),
    );
    return { index, readAt: meta.readAt };
  } catch {
    options.signal?.throwIfAborted();
    return null;
  }
}

/** The skins in the cached index, by id, whatever installation it is of; none without one. */
export async function cachedLazerSkins(cacheDir: string): Promise<Map<string, RecordedSkin>> {
  const meta = await readMeta(cacheDir);
  if (meta === null) return new Map();
  try {
    const { skins } = await readLazerIndexFile(path.join(cacheDir, LAZER_INDEX_FILE));
    return new Map([...skins].map(([id, { name }]) => [id, { name, folders: [meta.root] }]));
  } catch {
    return new Map();
  }
}

/**
 * Brings the index of the lazer installation at `options.root` up to date:
 * reads the database again when `client.realm` changed since the cached
 * index was made (or `force`), otherwise uses the cached index. When a read
 * fails, the cached index (if any) is returned with the problem. Cancelling
 * (`signal`) rejects.
 */
export async function scanLazer(options: LazerScanOptions): Promise<LazerScanResult> {
  const { root, cacheDir, signal } = options;
  const warn = options.warn ?? (() => {});
  const onProgress = throttleProgress(options.onProgress ?? (() => {}));
  const [meta, realm] = await Promise.all([readMeta(cacheDir), realmInfo(root)]);
  const known = meta !== null && meta.root === root;
  const unchanged =
    known &&
    realm !== null &&
    meta.realm.size === realm.size &&
    meta.realm.mtimeMs === realm.mtimeMs;

  const fallback = async (problem: LocalSourceProblem): Promise<LazerScanResult> => {
    if (!known) return { index: null, problem, readAt: null, complete: false };
    try {
      const { index } = await indexFrom(options, false, warn, onProgress);
      return { index, problem, readAt: meta.readAt, complete: false };
    } catch (error) {
      signal?.throwIfAborted();
      warn('The cached lazer index could not be read.', error);
      return { index: null, problem, readAt: null, complete: false };
    }
  };

  if (unchanged && !options.force) {
    // Nothing changed since the index in memory was made: keep it.
    const { previous } = options;
    if (previous && previous.readAt === meta.readAt && previous.index.root === root) {
      return { index: previous.index, problem: null, readAt: meta.readAt, complete: true };
    }
    try {
      const { index, complete } = await indexFrom(options, false, warn, onProgress);
      return { index, problem: null, readAt: meta.readAt, complete };
    } catch (error) {
      signal?.throwIfAborted();
      // A damaged cache: read the database again below.
      warn('The cached lazer index could not be read; the database is read again.', error);
    }
  }

  if (options.client === null) return fallback('helperMissing');
  await mkdir(cacheDir, { recursive: true });
  try {
    onProgress({ phase: 'lazerCopy', done: 0, total: 1 });
    let copied = false;
    const read = await readLazerRealm({
      client: options.client,
      lazerDir: root,
      cacheDir,
      indexFile: NEW_INDEX_FILE,
      log: (message) => warn(message),
      onProgress: (progress) => {
        if (!copied) {
          copied = true;
          onProgress({ phase: 'lazerCopy', done: 1, total: 1 });
        }
        onProgress({ phase: 'lazerRead', done: progress.done, total: progress.total });
      },
      ...(signal ? { signal } : {}),
    });
    if (read.status !== 'ok') {
      if (read.status === 'unsupported') {
        warn(`lazer's database cannot be read (${read.reason}): ${read.detail.join(', ')}`);
      } else if (read.status === 'failed') {
        warn(`Reading lazer's database failed: ${read.message}`);
      }
      return fallback(problemOf(read));
    }

    const readAt = Date.now();
    const { index, helperVersion, complete } = await indexFrom(
      options,
      false,
      warn,
      onProgress,
      NEW_INDEX_FILE,
    );
    // The time of the file as it was before the copy: a write since then means a new read next time.
    const after = realm ?? (await realmInfo(root));
    if (after !== null) {
      try {
        await replaceCached(cacheDir, meta, { root, realm: after, helperVersion, readAt });
      } catch (error) {
        warn('The lazer index could not be cached; the database is read again next time.', error);
      }
    }
    return { index, problem: null, readAt, complete };
  } finally {
    await rm(path.join(cacheDir, NEW_INDEX_FILE), { force: true }).catch(() => {});
  }
}
