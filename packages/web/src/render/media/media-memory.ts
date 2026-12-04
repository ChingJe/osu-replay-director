/**
 * How much memory the window may spend on decoded media in all: the one number (the studio
 * memory limit of the settings) from which the budgets of the caches that hold decoded video
 * frames, decoded sound windows, the file bytes read for them, the video decoders and the
 * pictures of the style thumbnails and of the smooth shapes are taken.
 * A cache asks for its budget when it adds something, so a lower limit takes effect at its next
 * addition; the listeners are told at once, so that what is over the new limit goes now.
 *
 * The caches decide what goes when they are over: the frame of a video that is shown and the
 * windows a sound is playing are never let go of, whatever the limit, and of the rest what is
 * farthest from where the clip is read goes first.
 */

const MIB = 1024 * 1024;

/** The limit when the user chose none, bytes. */
export const DEFAULT_MEDIA_MEMORY_BYTES = 1536 * MIB;

/** The parts of the limit each cache takes (they add up to one). */
const SHARES = {
  /** Decoded video frames and animation frames (as textures). */
  frames: 1 / 4,
  /** The bytes of the files read for them, in blocks. */
  blocks: 1 / 16,
  /** The video decoders (the frames they work on and refer back to). */
  decoders: 4 / 16,
  /** The decoded windows of the sound tracks of media files. */
  windows: 3 / 16,
  /** The copies of those windows that the studio's mix worker holds (it mixes from its own). */
  mixWindows: 1 / 16,
  /** The pictures the style thumbnails keep (RGBA bitmaps, 96 MiB at the default limit). */
  stills: 1 / 16,
  /**
   * The smooth pictures of the style packs' rounded and slanted shapes, counted for the texture and
   * the canvas it was drawn on (192 MiB at the default limit). A picture a view shows is kept
   * whatever this is; it limits the pictures kept for the next frame or a seek.
   */
  shapes: 1 / 8,
} as const;

export type MediaMemoryKind = keyof typeof SHARES;

/** What the reserved memory may take of the limit at most: the caches keep at least the rest. */
const MOST_RESERVED = 1 / 2;

class MediaMemory {
  #limit = DEFAULT_MEDIA_MEMORY_BYTES;
  readonly #listeners = new Set<() => void>();
  /** What others hold that is not a cache (the textures of the skins a video draws), by owner. */
  readonly #reserved = new Map<string, number>();

  /** The limit now, bytes. */
  get limit(): number {
    return this.#limit;
  }

  /** Sets the limit (bytes, above zero) and tells the listeners when it changed. */
  setLimit(bytes: number): void {
    if (!(bytes > 0) || !Number.isFinite(bytes))
      throw new RangeError('The limit must be above zero.');
    if (bytes === this.#limit) return;
    this.#limit = bytes;
    for (const listener of [...this.#listeners]) listener();
  }

  /**
   * Counts `bytes` held by `owner` (not a cache: the textures of the skins a video draws) against
   * the limit, so that the caches take their budgets from what is left; zero lets it go. The caches
   * keep at least half of the limit whatever is reserved. The listeners are told.
   */
  reserve(owner: string, bytes: number): void {
    const held = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
    if ((this.#reserved.get(owner) ?? 0) === held) return;
    if (held === 0) this.#reserved.delete(owner);
    else this.#reserved.set(owner, held);
    for (const listener of [...this.#listeners]) listener();
  }

  /** What is reserved in all now, bytes. */
  get reserved(): number {
    let sum = 0;
    for (const bytes of this.#reserved.values()) sum += bytes;
    return sum;
  }

  /** The bytes the cache of `kind` may hold now. */
  budget(kind: MediaMemoryKind): number {
    const left = Math.max(this.#limit * (1 - MOST_RESERVED), this.#limit - this.reserved);
    return Math.floor(left * SHARES[kind]);
  }

  /** Calls `listener` whenever the limit changes; returns what removes it. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

/** The window's limit and the budgets taken from it. */
export const mediaMemory = new MediaMemory();
