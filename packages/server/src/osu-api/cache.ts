/**
 * The osu! API's answers kept on disk, in the cache folder (`<cacheDir>/osu-api/`), so that the
 * same question is not asked twice within its lifetime and a video exported again shows the
 * same online data. One file per answer, named by the SHA-256 of its key; JSON answers as
 * `{ version: 1, key, storedAt, value }`, images as the bytes beside a small JSON header. Files
 * are written atomically; a damaged file counts as missing. Nothing in it is secret (tokens are
 * never cached).
 *
 * Lifetimes ({@link CACHE_LIFETIMES}): long for what rarely changes, short for rankings.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '../atomic-write.ts';
import { isFiniteNumber, isRecord } from '../json-guards.ts';

/** The kinds of cached answers. */
export type CacheKind = 'beatmap' | 'leaderboard' | 'user' | 'userBest' | 'avatar' | 'score';

/** How long each kind stays fresh, ms. A beatmap that is ranked, loved or approved is kept 30 days. */
export const CACHE_LIFETIMES: Readonly<Record<CacheKind, number>> = Object.freeze({
  beatmap: 7 * 24 * 3600_000,
  leaderboard: 3600_000,
  user: 3600_000,
  userBest: 3600_000,
  avatar: 7 * 24 * 3600_000,
  score: 24 * 3600_000,
});

export interface CacheEntry<T> {
  value: T;
  storedAt: number;
}

/** Bump when the files' format changes: files of another version count as missing. */
const CACHE_VERSION = 1;

/** Beatmap states whose difficulties no longer change. */
const SETTLED_STATES: ReadonlySet<unknown> = new Set(['ranked', 'loved', 'approved']);
const SETTLED_BEATMAP_LIFETIME = 30 * 24 * 3600_000;

/** How long `value` of `kind` stays fresh. */
function lifetimeOf(kind: CacheKind, value: unknown): number {
  if (kind === 'beatmap' && isRecord(value) && SETTLED_STATES.has(value.status)) {
    return SETTLED_BEATMAP_LIFETIME;
  }
  return CACHE_LIFETIMES[kind];
}

/**
 * The first line of every file. For JSON answers it is the whole file; for images
 * (`bytes: true`) the bytes follow the line, and `fields` holds the value's other properties
 * (an image's `mime`), or is absent when the value is a bare `ArrayBuffer`.
 */
interface Header {
  version: number;
  key: string;
  storedAt: number;
  value?: unknown;
  bytes?: true;
  fields?: Record<string, unknown>;
}

const NEWLINE = 0x0a;

/** A value with an `ArrayBuffer` in it, split into the bytes and the rest. */
function splitBytes(
  value: unknown,
): { data: ArrayBuffer; fields?: Record<string, unknown> } | null {
  if (value instanceof ArrayBuffer) return { data: value };
  if (!isRecord(value) || !(value.data instanceof ArrayBuffer)) return null;
  const { data, ...fields } = value;
  return { data, fields };
}

export class ApiCache {
  private readonly folder: string;
  private readonly now: () => number;

  /** @param folder absolute; created when first written. */
  constructor(options: { folder: string; now?: () => number }) {
    this.folder = options.folder;
    this.now = options.now ?? Date.now;
  }

  /** The fresh entry of `key`, or null (missing, expired, or unreadable). */
  async get<T>(kind: CacheKind, key: string): Promise<CacheEntry<T> | null> {
    const fullKey = `${kind}:${key}`;
    let contents: Buffer;
    try {
      contents = await readFile(this.fileOf(fullKey));
    } catch {
      return null;
    }
    const end = contents.indexOf(NEWLINE);
    let header: Header;
    try {
      const parsed: unknown = JSON.parse(contents.toString('utf-8', 0, end < 0 ? undefined : end));
      if (!isHeader(parsed)) return null;
      header = parsed;
    } catch {
      return null;
    }
    if (header.version !== CACHE_VERSION || header.key !== fullKey) return null;
    let value: unknown;
    if (header.bytes) {
      if (end < 0) return null;
      const data = new Uint8Array(contents.subarray(end + 1)).buffer;
      value = header.fields === undefined ? data : { ...header.fields, data };
    } else {
      if (end >= 0 || !('value' in header)) return null;
      value = header.value;
    }
    const age = this.now() - header.storedAt;
    if (age < 0 || age >= lifetimeOf(kind, value)) return null;
    return { value: value as T, storedAt: header.storedAt };
  }

  /** Stores `value` under `key` (JSON-serialisable; `ArrayBuffer` for images). */
  async set(kind: CacheKind, key: string, value: unknown): Promise<void> {
    const fullKey = `${kind}:${key}`;
    const base = { version: CACHE_VERSION, key: fullKey, storedAt: this.now() };
    const bytes = splitBytes(value);
    let contents: string | Uint8Array;
    if (bytes === null) {
      contents = JSON.stringify({ ...base, value });
    } else {
      const header: Header = { ...base, bytes: true };
      if (bytes.fields !== undefined) header.fields = bytes.fields;
      contents = Buffer.concat([
        Buffer.from(`${JSON.stringify(header)}\n`, 'utf-8'),
        new Uint8Array(bytes.data),
      ]);
    }
    await mkdir(this.folder, { recursive: true });
    await writeFileAtomic(this.fileOf(fullKey), contents);
  }

  /** Total size of the cache, bytes (`StorageUsage.apiCache`). */
  async size(): Promise<number> {
    let names: string[];
    try {
      names = await readdir(this.folder);
    } catch {
      return 0;
    }
    let total = 0;
    for (const name of names) {
      try {
        const info = await stat(path.join(this.folder, name));
        if (info.isFile()) total += info.size;
      } catch {
        // Removed meanwhile.
      }
    }
    return total;
  }

  /** Deletes every entry. */
  async clear(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true });
  }

  private fileOf(fullKey: string): string {
    return path.join(this.folder, createHash('sha256').update(fullKey).digest('hex'));
  }
}

function isHeader(value: unknown): value is Header {
  return (
    isRecord(value) &&
    isFiniteNumber(value.version) &&
    typeof value.key === 'string' &&
    isFiniteNumber(value.storedAt) &&
    (value.bytes === undefined || value.bytes === true) &&
    (value.fields === undefined || isRecord(value.fields))
  );
}
