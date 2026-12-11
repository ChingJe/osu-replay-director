/**
 * A memory budget, in bytes, for decoded pictures that several caches share: the library list's
 * thumbnails and the Top plays covers. Each cache works on a {@link PictureScope} of its own
 * (its keys, its `clear`), while the least recently used picture of all of them goes first when
 * the total is over the limit.
 */

interface Entry<T> {
  readonly scope: number;
  readonly key: string;
  readonly value: T;
  readonly bytes: number;
}

/** What one cache sees of the budget. */
export interface PictureScope<T> {
  /** The picture, which becomes the newest. */
  get(key: string): T | undefined;
  /** Keeps a picture (the newest); older ones are let go of until the total fits. */
  set(key: string, value: T): void;
  /** Lets go of every picture of this scope only. */
  clear(): void;
}

export interface PictureBudgetOptions<T> {
  readonly limitBytes: number;
  /** The memory a picture holds. */
  readonly sizeOf: (value: T) => number;
  /** Frees a picture that is let go of (`ImageBitmap.close`). */
  readonly release?: (value: T) => void;
}

export class PictureBudget<T> {
  /** Least recently used first (a Map iterates in insertion order). */
  private readonly entries = new Map<string, Entry<T>>();
  private limit: number;
  private total = 0;
  private scopes = 0;
  private readonly sizeOf: (value: T) => number;
  private readonly release: (value: T) => void;

  constructor(options: PictureBudgetOptions<T>) {
    this.limit = Math.max(0, options.limitBytes);
    this.sizeOf = options.sizeOf;
    this.release = options.release ?? (() => {});
  }

  /** The bytes held now. */
  get bytes(): number {
    return this.total;
  }

  /** The limit now. */
  get limitBytes(): number {
    return this.limit;
  }

  get size(): number {
    return this.entries.size;
  }

  /** Changes the limit; what is over a lowered one goes at once. */
  setLimit(limitBytes: number): void {
    this.limit = Math.max(0, limitBytes);
    this.trim();
  }

  scope(): PictureScope<T> {
    const id = this.scopes++;
    const name = (key: string): string => `${id}\n${key}`;
    return {
      get: (key) => {
        const entry = this.entries.get(name(key));
        if (entry === undefined) return undefined;
        this.entries.delete(name(key));
        this.entries.set(name(key), entry);
        return entry.value;
      },
      set: (key, value) => {
        this.drop(name(key));
        const bytes = Math.max(0, this.sizeOf(value));
        this.entries.set(name(key), { scope: id, key, value, bytes });
        this.total += bytes;
        this.trim();
      },
      clear: () => {
        for (const [full, entry] of [...this.entries]) if (entry.scope === id) this.drop(full);
      },
    };
  }

  private drop(full: string): void {
    const entry = this.entries.get(full);
    if (entry === undefined) return;
    this.entries.delete(full);
    this.total -= entry.bytes;
    this.release(entry.value);
  }

  /**
   * Lets go of the oldest pictures until the total fits. The newest stays even when it alone is
   * over the limit: whoever asked for it is about to draw it.
   */
  private trim(): void {
    while (this.total > this.limit && this.entries.size > 1) {
      const oldest = this.entries.keys().next().value as string;
      this.drop(oldest);
    }
  }
}
