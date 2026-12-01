/**
 * An index of the `.osu` files of an osu! stable Songs folder by the MD5 of
 * their bytes (how replays name their beatmap), cached in a file so that only
 * new or changed files are read again. The Songs folder is only read.
 */
import { createHash } from 'node:crypto';
import type { Dirent, Stats } from 'node:fs';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workerCount } from './e2e-parallel.ts';

const CACHE_FORMAT = 1;

interface CachedFile {
  readonly size: number;
  readonly mtimeMs: number;
  readonly md5: string;
}

type CachedFiles = Record<string, CachedFile>;

/**
 * Where the index of `songsDir` is cached unless another file is given. In a run of the
 * end-to-end tests with several workers each worker has a file of its own, so that two never write
 * the same one.
 */
export function defaultCachePath(
  songsDir: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const key = createHash('sha1').update(path.resolve(songsDir)).digest('hex').slice(0, 16);
  const worker = workerCount(env) > 1 ? `-worker-${env.VITEST_POOL_ID ?? '1'}` : '';
  return path.join(os.tmpdir(), 'osu-replay-director', `beatmap-index-${key}${worker}.json`);
}

function readCache(cachePath: string, songsDir: string): CachedFiles {
  if (!existsSync(cachePath)) return {};
  try {
    const cache = JSON.parse(readFileSync(cachePath, 'utf8')) as {
      format?: number;
      songsDir?: string;
      files: CachedFiles;
    };
    if (cache.format === CACHE_FORMAT && cache.songsDir === path.resolve(songsDir)) {
      return cache.files;
    }
  } catch {
    // A broken cache is rebuilt.
  }
  return {};
}

/**
 * The `.osu` files of `songsDir`: those directly inside it and those directly
 * inside its set folders, as stable keeps them. Paths are relative to it.
 */
function listBeatmapFiles(songsDir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(songsDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.osu')) files.push(entry.name);
    if (!entry.isDirectory()) continue;
    let inner: Dirent[];
    try {
      inner = readdirSync(path.join(songsDir, entry.name), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const file of inner) {
      if (file.isFile() && file.name.toLowerCase().endsWith('.osu')) {
        files.push(path.join(entry.name, file.name));
      }
    }
  }
  return files.sort();
}

/**
 * Builds (or refreshes) the index of `songsDir` and returns a map from MD5
 * (lower-case hex) to the file's absolute path. `onProgress` is called with
 * the number of files hashed so far and the number to hash.
 */
export function buildBeatmapIndex(
  songsDir: string,
  cachePath: string = defaultCachePath(songsDir),
  onProgress: (done: number, total: number) => void = () => {},
): Map<string, string> {
  const cached = readCache(cachePath, songsDir);
  const files: CachedFiles = {};
  const toHash: [string, Stats][] = [];
  for (const relative of listBeatmapFiles(songsDir)) {
    let stat: Stats;
    try {
      stat = statSync(path.join(songsDir, relative));
    } catch {
      continue;
    }
    const known = cached[relative];
    if (known && known.size === stat.size && known.mtimeMs === stat.mtimeMs) {
      files[relative] = known;
    } else {
      toHash.push([relative, stat]);
    }
  }
  toHash.forEach(([relative, stat], index) => {
    const md5 = createHash('md5')
      .update(readFileSync(path.join(songsDir, relative)))
      .digest('hex');
    files[relative] = { size: stat.size, mtimeMs: stat.mtimeMs, md5 };
    if (index % 500 === 499) onProgress(index + 1, toHash.length);
  });
  if (toHash.length > 0 || Object.keys(cached).length !== Object.keys(files).length) {
    mkdirSync(path.dirname(cachePath), { recursive: true });
    const cache = { format: CACHE_FORMAT, songsDir: path.resolve(songsDir), files };
    writeFileSync(cachePath, JSON.stringify(cache));
  }
  const byMd5 = new Map<string, string>();
  for (const [relative, { md5 }] of Object.entries(files)) {
    if (!byMd5.has(md5)) byMd5.set(md5, path.join(songsDir, relative));
  }
  return byMd5;
}
