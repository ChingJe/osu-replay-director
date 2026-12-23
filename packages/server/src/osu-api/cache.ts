/**
 * The osu! API's answers kept on disk, one JSON file per answer. An expired one stays until a newer
 * answer replaces it. The pictures (`pictures.ts`) are in a folder within, counted and cleared too.
 */

import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_API_REFRESH_MS } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isFiniteNumber, isRecord } from '../fs/json-guards.ts';
import { folderSize } from '../storage-usage.ts';

/** The kinds of cached answers. */
export type CacheKind = 'beatmap' | 'leaderboard' | 'user' | 'userBest' | 'picture' | 'score';

/** The kinds whose lifetime is the user's setting: what changes as people play. */
type SettingKind = 'leaderboard' | 'user' | 'userBest';

/**
 * How long each other kind stays fresh, ms (the {@link SettingKind}s have no entry: the setting
 * decides them). A beatmap that is ranked, loved or approved is kept 30
 * days. A picture's address changes whenever the player changes their picture (the website adds
 * its date), so what was downloaded from one address stays right; it is kept 30 days too (an address with no picture, a day).
 */
export const CACHE_LIFETIMES: Readonly<Record<Exclude<CacheKind, SettingKind>, number>> =
  Object.freeze({
    beatmap: 7 * 24 * 3600_000,
    picture: 30 * 24 * 3600_000,
    score: 24 * 3600_000,
  });

export interface CacheEntry<T> {
  value: T;
  storedAt: number;
}

export interface KeptEntry<T> extends CacheEntry<T> {
  expired: boolean;
}

/** An entry's file name: the SHA-256 of its key. Temporary files have other names. */
const ENTRY_FILE = /^[0-9a-f]{64}$/;
/** Files read at once when many entries are looked at. */
const READ_AT_ONCE = 32;

/** `of` each of `items`, in order, no more than {@link READ_AT_ONCE} of them at once. */
export async function inGroups<T, R>(
  items: readonly T[],
  of: (item: T) => Promise<R>,
): Promise<R[]> {
  const done: R[] = [];
  for (let at = 0; at < items.length; at += READ_AT_ONCE) {
    done.push(...(await Promise.all(items.slice(at, at + READ_AT_ONCE).map(of))));
  }
  return done;
}

/**
 * The format of each kind's files: bumped when the file layout or the shape of a kind's values
 * changes, so that files of another version count as missing (only the kinds that changed are
 * asked for again).
 */
const CACHE_VERSIONS: Readonly<Record<CacheKind, number>> = Object.freeze({
  beatmap: 1,
  leaderboard: 1,
  user: 1,
  userBest: 1,
  picture: 1,
  score: 1,
});

/** Beatmap states whose difficulties no longer change. */
const SETTLED_STATES: ReadonlySet<unknown> = new Set(['ranked', 'loved', 'approved']);
const SETTLED_BEATMAP_LIFETIME = 30 * 24 * 3600_000;
/**
 * An address the image host had no picture at: asked again a day later, since a player's new
 * picture may not be there yet when the website first names it.
 */
const MISSING_PICTURE_LIFETIME = 24 * 3600_000;

const SETTING_KINDS: ReadonlySet<CacheKind> = new Set<SettingKind>([
  'leaderboard',
  'user',
  'userBest',
]);

/** How long `value` of `kind` stays fresh; `refreshMs` is the user's choice for the rankings. */
function lifetimeOf(kind: CacheKind, value: unknown, refreshMs: number): number {
  if (SETTING_KINDS.has(kind)) return refreshMs;
  if (kind === 'beatmap' && isRecord(value) && SETTLED_STATES.has(value.status)) {
    return SETTLED_BEATMAP_LIFETIME;
  }
  if (kind === 'picture' && value === null) return MISSING_PICTURE_LIFETIME;
  return CACHE_LIFETIMES[kind as Exclude<CacheKind, SettingKind>];
}

export class ApiCache {
  private readonly folder: string;
  private readonly now: () => number;
  private readonly refreshMs: () => Promise<number> | number;

  /** @param folder absolute; created when first written. */
  constructor(options: {
    folder: string;
    now?: () => number;
    /** The user's lifetime of leaderboards, players and best scores, ms; default one hour. */
    refreshMs?: () => Promise<number> | number;
  }) {
    this.folder = options.folder;
    this.now = options.now ?? Date.now;
    this.refreshMs = options.refreshMs ?? (() => DEFAULT_API_REFRESH_MS);
  }

  /** The fresh entry of `key`, or null (missing, expired, or unreadable). */
  async get<T>(kind: CacheKind, key: string): Promise<CacheEntry<T> | null> {
    const kept = await this.kept<T>(kind, key);
    return kept === null || kept.expired ? null : { value: kept.value, storedAt: kept.storedAt };
  }

  /** The entry of `key`, however old; null when it is missing or unreadable. */
  async kept<T>(kind: CacheKind, key: string): Promise<KeptEntry<T> | null> {
    const fullKey = `${kind}:${key}`;
    let entry: unknown;
    try {
      entry = JSON.parse(await readFile(this.fileOf(fullKey), 'utf-8'));
    } catch {
      return null;
    }
    if (!isEntry(entry) || entry.version !== CACHE_VERSIONS[kind] || entry.key !== fullKey) {
      return null;
    }
    const age = this.now() - entry.storedAt;
    // A setting that cannot be read leaves the default, never a failed look-up.
    const refreshMs = SETTING_KINDS.has(kind)
      ? await Promise.resolve(this.refreshMs()).catch(() => DEFAULT_API_REFRESH_MS)
      : DEFAULT_API_REFRESH_MS;
    const expired = age < 0 || age >= lifetimeOf(kind, entry.value, refreshMs);
    return { value: entry.value as T, storedAt: entry.storedAt, expired };
  }

  /** Every readable entry of `kind`, however old, in no particular order. */
  async all<T>(kind: CacheKind): Promise<CacheEntry<T>[]> {
    const names = await readdir(this.folder).catch(() => []);
    const files = names.filter((name) => ENTRY_FILE.test(name));
    // The order `set` writes: the other kinds are passed over without being read whole.
    const start = Buffer.from(`{"version":${CACHE_VERSIONS[kind]},"key":"${kind}:`);
    const found: CacheEntry<T>[] = [];
    await inGroups(files, async (name) => {
      const entry = await entryStartingWith(path.join(this.folder, name), start);
      if (entry === null || this.fileOf(entry.key) !== path.join(this.folder, name)) return;
      found.push({ value: entry.value as T, storedAt: entry.storedAt });
    });
    return found;
  }

  /** Stores `value` (JSON-serialisable) under `key`. */
  async set(kind: CacheKind, key: string, value: unknown): Promise<void> {
    const fullKey = `${kind}:${key}`;
    const entry = { version: CACHE_VERSIONS[kind], key: fullKey, storedAt: this.now(), value };
    await mkdir(this.folder, { recursive: true });
    await writeFileAtomic(this.fileOf(fullKey), JSON.stringify(entry));
  }

  async remove(kind: CacheKind, key: string): Promise<void> {
    await rm(this.fileOf(`${kind}:${key}`), { force: true });
  }

  /** Total size of the cache, bytes, the pictures in it included (`StorageUsage.apiCache`). */
  size(): Promise<number> {
    return folderSize(this.folder);
  }

  /** Deletes every entry. */
  async clear(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true });
  }

  private fileOf(fullKey: string): string {
    return path.join(this.folder, createHash('sha256').update(fullKey).digest('hex'));
  }
}

/** The entry in `file` when it begins with `start`; null otherwise, or when it cannot be read. */
async function entryStartingWith(file: string, start: Buffer): Promise<Entry | null> {
  try {
    const handle = await open(file);
    try {
      const head = Buffer.alloc(start.length);
      await handle.read(head, 0, head.length, 0);
      if (!head.equals(start)) return null;
      const entry: unknown = JSON.parse(await handle.readFile('utf-8'));
      return isEntry(entry) ? entry : null;
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

/** What every file holds. */
interface Entry {
  version: number;
  key: string;
  storedAt: number;
  value: unknown;
}

function isEntry(value: unknown): value is Entry {
  return (
    isRecord(value) &&
    isFiniteNumber(value.version) &&
    typeof value.key === 'string' &&
    isFiniteNumber(value.storedAt) &&
    'value' in value
  );
}
