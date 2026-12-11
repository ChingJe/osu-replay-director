import { readdir } from 'node:fs/promises';
import { foldName } from '@ord/core';

/** One directory's entries, prepared for exact and case-insensitive lookups. */
interface Listing {
  names: ReadonlySet<string>;
  /** Folded name -> the first entry (in sort order) with that folded name. */
  byFoldedName: ReadonlyMap<string, string>;
}

/**
 * How many listings are kept. A beatmap folder's listing takes about 3 KB and a skin's about
 * 70 KB (185 KB for one of 2,000 files), so 256 are under 1 MB for beatmaps and 45 MB only if
 * every one is a huge skin; a listing that is missing is read again in 0.1-4 ms. There is no
 * trade-off worth a setting.
 */
const DEFAULT_MAX_DIRECTORIES = 256;

async function readListing(dir: string): Promise<Listing | null> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return null;
  }
  entries.sort();
  const byFoldedName = new Map<string, string>();
  for (const entry of entries) {
    const folded = foldName(entry);
    if (!byFoldedName.has(folded)) byFoldedName.set(folded, entry);
  }
  return { names: new Set(entries), byFoldedName };
}

function lookUp(listing: Listing, name: string): string | null {
  if (listing.names.has(name)) return name;
  return listing.byFoldedName.get(foldName(name)) ?? null;
}

/**
 * Finds entries in directories by name, case-insensitively, keeping recent
 * directory listings in memory: a skin folder can hold thousands of files and
 * every file request looks names up level by level.
 *
 * A cached listing can go stale when the folder changes. A name that is not
 * in the cached listing triggers one fresh read, so files added later are
 * still found; callers that replace or rename entries (imports) call
 * {@link clear} afterwards. At most `maxDirectories` listings are kept; the
 * least recently used one is dropped first.
 */
export class DirectoryListings {
  private readonly cache = new Map<string, Listing>();
  private readonly maxDirectories: number;

  constructor(maxDirectories = DEFAULT_MAX_DIRECTORIES) {
    this.maxDirectories = maxDirectories;
  }

  /**
   * The entry of `dir` named `name`: an exact match when there is one,
   * otherwise the first (in sort order) entry whose name folds to the same
   * string. Null when there is none or the directory cannot be read.
   */
  async find(dir: string, name: string): Promise<string | null> {
    const cached = this.cache.get(dir);
    if (cached) {
      // Mark as most recently used.
      this.cache.delete(dir);
      this.cache.set(dir, cached);
      const found = lookUp(cached, name);
      if (found !== null) return found;
    }
    const listing = await readListing(dir);
    if (!listing) {
      this.cache.delete(dir);
      return null;
    }
    this.remember(dir, listing);
    return lookUp(listing, name);
  }

  /** Forgets every listing; call after changing the folders being served. */
  clear(): void {
    this.cache.clear();
  }

  private remember(dir: string, listing: Listing): void {
    this.cache.delete(dir);
    this.cache.set(dir, listing);
    while (this.cache.size > this.maxDirectories) {
      const oldest = this.cache.keys().next().value as string;
      this.cache.delete(oldest);
    }
  }
}
