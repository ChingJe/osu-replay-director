/**
 * The pictures `StillPack` has drawn, kept by what each is a function of: the least recently
 * used goes when there are too many. Nothing here draws; the cache only keeps and lets go.
 */

/** What a cache holds as a whole, besides how many: the bytes of its values. */
interface StillBudget<T> {
  /** The most bytes the cache keeps, asked at each addition and trim (the value just added is kept even when it alone is over). */
  readonly bytes: () => number;
  /** The bytes a value takes. */
  readonly weigh: (value: T) => number;
}

/**
 * A least-recently-used store of at most `limit` values (and, with a `budget`, at most that many
 * bytes); `release` is called for each one dropped.
 */
export class StillCache<T> {
  private readonly entries = new Map<string, T>();
  private held = 0;

  private readonly limit: number;
  private readonly release: (value: T) => void;
  private readonly budget: StillBudget<T> | null;

  constructor(limit: number, release: (value: T) => void, budget: StillBudget<T> | null = null) {
    this.limit = limit;
    this.release = release;
    this.budget = budget;
  }

  private weight(value: T): number {
    return this.budget === null ? 0 : this.budget.weigh(value);
  }

  get size(): number {
    return this.entries.size;
  }

  /** The value under `key`, which becomes the most recently used; undefined for none. */
  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  /** Keeps `value` under `key` as the most recently used, letting go of the oldest ones beyond the limit. */
  set(key: string, value: T): void {
    const before = this.entries.get(key);
    if (before !== undefined) {
      this.held -= this.weight(before);
      if (before !== value) this.release(before);
    }
    this.entries.delete(key);
    this.entries.set(key, value);
    this.held += this.weight(value);
    this.trim();
  }

  /** Lets go of the least recently used while over the limits (also when the byte budget was lowered). */
  trim(): void {
    for (const [oldest, old] of this.entries) {
      const over =
        this.entries.size > this.limit ||
        (this.budget !== null && this.held > this.budget.bytes() && this.entries.size > 1);
      if (!over) break;
      this.entries.delete(oldest);
      this.held -= this.weight(old);
      this.release(old);
    }
  }

  clear(): void {
    for (const value of this.entries.values()) this.release(value);
    this.entries.clear();
    this.held = 0;
  }
}

/**
 * What a still picture is a function of, as one string: the pack (its id and the hash of its
 * archive, so that another version is another picture), the option values, the data, the theme,
 * the time and the size. Option and object keys are put in order, so that the same values give
 * the same key whichever way they were built.
 */
export function stillKey(parts: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(parts, (_key, value: unknown) =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : value,
  );
}
