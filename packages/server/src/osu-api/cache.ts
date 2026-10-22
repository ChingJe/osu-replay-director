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

export class ApiCache {
  /** @param folder absolute; created when first written. */
  constructor(options: { folder: string; now?: () => number }) {
    void options;
  }

  /** The fresh entry of `key`, or null (missing, expired, or unreadable). */
  get<T>(kind: CacheKind, key: string): Promise<CacheEntry<T> | null> {
    void kind;
    void key;
    return Promise.reject(new Error('not implemented'));
  }

  /** Stores `value` under `key` (JSON-serialisable; `ArrayBuffer` for images). */
  set(kind: CacheKind, key: string, value: unknown): Promise<void> {
    void kind;
    void key;
    void value;
    return Promise.reject(new Error('not implemented'));
  }

  /** Total size of the cache, bytes (`StorageUsage.apiCache`). */
  size(): Promise<number> {
    return Promise.reject(new Error('not implemented'));
  }

  /** Deletes every entry. */
  clear(): Promise<void> {
    return Promise.reject(new Error('not implemented'));
  }
}
