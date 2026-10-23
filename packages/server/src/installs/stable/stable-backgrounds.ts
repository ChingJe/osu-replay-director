/**
 * The background images of stable's beatmaps. `osu!.db` does not name them, so each
 * difficulty's `.osu` is read, only as far as its background event: the `[Events]` section
 * comes before the timing points and hit objects, so a few kilobytes are enough. The names are
 * cached by the `.osu` file's MD5 (`<cache>/local/stable-backgrounds.json`): a file whose
 * contents change gets a new MD5 in `osu!.db`, and a known MD5 is never read again, so later
 * scans read only new difficulties. The reading runs after the scan has listed the sets (see
 * `ScanOutcome.refine`), a few files at a time.
 */

import type { Dirent } from 'node:fs';
import { mkdir, open, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { foldName, isMd5Hex, parseBeatmap } from '@ord/core';
import { writeFileAtomic } from '../../atomic-write.ts';
import { isLockError } from '../../file-locks.ts';
import { isRecord } from '../../json-guards.ts';
import { isSafeSegment } from '../../path-safety.ts';
import type { ProgressListener } from '../scan-progress.ts';

/** Bump whenever the shape or the meaning of the cache changes. */
const CACHE_FORMAT = 1;

/** How much of a `.osu` is read at a time, and at most (a background event after that is ignored). */
const CHUNK_BYTES = 16 * 1024;
const MAX_HEAD_BYTES = 1024 * 1024;

/** Files read at once: the Songs folder is often on a slow disk (or, in WSL, a Windows drive). */
const CONCURRENCY = 4;

/** How often the names found so far are handed out and saved while the reading goes on. */
const FLUSH_INTERVAL_MS = 10_000;

/** The background image's name of each difficulty by `.osu` MD5; null for none. */
export type BackgroundNames = Map<string, string | null>;

/** Where the cache of background names lives inside the cache folder. */
export function stableBackgroundsPath(cacheDir: string): string {
  return path.join(cacheDir, 'local', 'stable-backgrounds.json');
}

/** A name that can be served: `/`-separated plain names; null otherwise. */
function servableName(name: string | undefined): string | null {
  if (name === undefined || name === '') return null;
  return name.split('/').every(isSafeSegment) ? name : null;
}

/** Whether `line` (trimmed) is a background event (`0,0,"bg.jpg",0,0`). */
function isBackgroundEvent(line: string): boolean {
  const parts = line.split(',');
  const type = parts[0]!.trim();
  return parts.length >= 3 && (type === '0' || type === 'Background');
}

/**
 * The start of a `.osu` text up to and including its first background event, or up to the
 * section after `[Events]`; null when `text` (the start of the file, `complete` when it is all
 * of it) does not reach either yet.
 */
export function headThroughBackground(text: string, complete: boolean): string | null {
  let section = '';
  let start = 0;
  while (start < text.length) {
    const newline = text.indexOf('\n', start);
    if (newline === -1 && !complete) return null;
    const end = newline === -1 ? text.length : newline + 1;
    const line = text.slice(start, end).trim();
    const header = /^\[(.+)\]$/.exec(line)?.[1];
    if (header !== undefined) {
      if (section === 'Events') return text.slice(0, start);
      section = header;
    } else if (section === 'Events' && isBackgroundEvent(line)) {
      return text.slice(0, end);
    }
    start = end;
  }
  return complete ? text : null;
}

/** The background image's name in the `.osu` at `file` (as `parseBeatmap` reads it); null for none. */
export async function readBackgroundName(file: string): Promise<string | null> {
  const handle = await open(file, 'r');
  try {
    const decoder = new TextDecoder('utf-8');
    const buffer = Buffer.alloc(CHUNK_BYTES);
    let text = '';
    let position = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, CHUNK_BYTES, position);
      position += bytesRead;
      const complete = bytesRead === 0 || position >= MAX_HEAD_BYTES;
      text += decoder.decode(buffer.subarray(0, bytesRead), { stream: !complete });
      const head = headThroughBackground(text, complete);
      if (head === null) continue;
      try {
        return servableName(parseBeatmap(head).events.background?.filename);
      } catch {
        // Not a beatmap (no format header).
        return null;
      }
    }
  } finally {
    await handle.close();
  }
}

/** The cached names; empty when the cache is missing, malformed or of another format. */
export async function readBackgroundCache(cacheDir: string): Promise<BackgroundNames> {
  const names: BackgroundNames = new Map();
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(stableBackgroundsPath(cacheDir), 'utf-8'));
  } catch {
    return names;
  }
  if (!isRecord(parsed) || parsed.format !== CACHE_FORMAT || !isRecord(parsed.backgrounds)) {
    return names;
  }
  for (const [md5, name] of Object.entries(parsed.backgrounds)) {
    const valid = name === null || (typeof name === 'string' && servableName(name) === name);
    if (!isMd5Hex(md5) || !valid) return new Map();
    names.set(md5, name);
  }
  return names;
}

async function writeBackgroundCache(cacheDir: string, names: BackgroundNames): Promise<void> {
  const file = stableBackgroundsPath(cacheDir);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFileAtomic(
    file,
    JSON.stringify({ format: CACHE_FORMAT, backgrounds: Object.fromEntries(names) }),
  );
}

/** One `.osu` whose background is not known yet. */
export interface BackgroundTask {
  md5: string;
  /** The set's folder (absolute). */
  folder: string;
  /** The `.osu` file's name as `osu!.db` gives it (its case may differ on disk). */
  osuFile: string;
}

export interface ReadBackgroundsOptions {
  tasks: readonly BackgroundTask[];
  /** The names known (the cache's); the names found are added and the whole is saved. */
  known: BackgroundNames;
  cacheDir: string;
  /** Stops the reading; what was found so far is still handed out and saved. */
  signal?: AbortSignal | undefined;
  onProgress?: ProgressListener;
  /** Hears the names found, every few seconds and at the end. */
  onFound(found: BackgroundNames): void;
  warn: (message: string, error?: unknown) => void;
  /** For tests. */
  flushIntervalMs?: number;
}

/** The entry of `folder` named `name` in any case; null when there is none. */
async function findInFolder(folder: string, name: string): Promise<string | null> {
  let entries: Dirent[];
  try {
    entries = await readdir(folder, { withFileTypes: true });
  } catch {
    return null;
  }
  const key = foldName(name);
  return entries.find((entry) => entry.isFile() && foldName(entry.name) === key)?.name ?? null;
}

/**
 * The background of one task: a name, or null for a file read that names none. Undefined when
 * the file is not there (osu!.db lists a file that is gone, or a folder cannot be listed) or is
 * held by another program: tried again on the next scan. Other read errors are thrown.
 */
async function backgroundOf(task: BackgroundTask): Promise<string | null | undefined> {
  try {
    return await readBackgroundName(path.join(task.folder, task.osuFile));
  } catch (error) {
    // Held by another program (stable saving the beatmap).
    if (isLockError(error)) return undefined;
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // osu!.db's name in another case than the file's, on a file system where case matters.
  const actual = await findInFolder(task.folder, task.osuFile);
  return actual === null ? undefined : readBackgroundName(path.join(task.folder, actual));
}

/**
 * Reads the backgrounds of `tasks`, a few files at a time, and hands the names out (and saves
 * them with the known ones) every few seconds and at the end, also when cancelled. Only definite
 * answers are kept (a background found, or a file read that names none): a file that is missing
 * or cannot be read is tried again on the next scan.
 */
export async function readBackgrounds(options: ReadBackgroundsOptions): Promise<void> {
  const { tasks, known, signal } = options;
  const total = tasks.length;
  const interval = options.flushIntervalMs ?? FLUSH_INTERVAL_MS;
  let pending: BackgroundNames = new Map();
  let lastFlush = performance.now();
  let failures = 0;
  let next = 0;
  let done = 0;

  const flush = async (): Promise<void> => {
    lastFlush = performance.now();
    if (pending.size === 0) return;
    const found = pending;
    pending = new Map();
    for (const [md5, name] of found) known.set(md5, name);
    options.onFound(found);
    try {
      await writeBackgroundCache(options.cacheDir, known);
    } catch (error) {
      options.warn('The names of stable backgrounds could not be cached.', error);
    }
  };

  const worker = async (): Promise<void> => {
    while (next < total && !signal?.aborted) {
      const task = tasks[next++]!;
      let name: string | null | undefined;
      try {
        name = await backgroundOf(task);
      } catch {
        failures++;
        name = undefined;
      }
      if (name !== undefined) pending.set(task.md5, name);
      done++;
      options.onProgress?.({ phase: 'backgrounds', done, total });
      if (performance.now() - lastFlush >= interval) await flush();
    }
  };

  options.onProgress?.({ phase: 'backgrounds', done: 0, total });
  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));
  } finally {
    await flush();
    if (failures > 0) {
      options.warn(`${failures} stable beatmap file(s) could not be read for their background.`);
    }
  }
  signal?.throwIfAborted();
}
