/**
 * The osu! API's answers kept on disk, in the cache folder (`<cacheDir>/osu-api/`), so that the
 * same question is not asked twice within its lifetime and a video exported again shows the
 * same online data. One JSON file per answer, named by the SHA-256 of its key, as
 * `{ version, key, storedAt, value }` (`version`: the format of its kind's values). Files are
 * written atomically; a damaged file counts as missing. Nothing in it is secret (tokens are
 * never cached). The pictures downloaded (`pictures.ts`) are kept in a folder within
 * it, so that its size and clearing count them too.
 *
 * Lifetimes ({@link CACHE_LIFETIMES}): long for what rarely changes, short for rankings. The
 * lifetime of the rankings (leaderboards, players, best scores) is the user's setting, read at
 * every look at an entry, so that a change applies to what is already stored.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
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
    if (age < 0 || age >= lifetimeOf(kind, entry.value, refreshMs)) return null;
    return { value: entry.value as T, storedAt: entry.storedAt };
  }

  /** Stores `value` (JSON-serialisable) under `key`. */
  async set(kind: CacheKind, key: string, value: unknown): Promise<void> {
    const fullKey = `${kind}:${key}`;
    const entry = { version: CACHE_VERSIONS[kind], key: fullKey, storedAt: this.now(), value };
    await mkdir(this.folder, { recursive: true });
    await writeFileAtomic(this.fileOf(fullKey), JSON.stringify(entry));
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
