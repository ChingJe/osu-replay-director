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
  decoders: 3 / 16,
  /** The decoded windows of the sound tracks of media files. */
  windows: 3 / 16,
  /** The copies of those windows that the studio's mix worker holds (it mixes from its own). */
  mixWindows: 1 / 16,
  /** The pictures the style thumbnails keep (RGBA bitmaps, 192 MiB at the default limit). */
  stills: 1 / 8,
  /**
   * The smooth pictures of the style packs' rounded and slanted shapes, counted for the texture and
   * the canvas it was drawn on (192 MiB at the default limit). A picture a view shows is kept
   * whatever this is; it limits the pictures kept for the next frame or a seek.
   */
  shapes: 1 / 8,
} as const;

export type MediaMemoryKind = keyof typeof SHARES;

class MediaMemory {
  #limit = DEFAULT_MEDIA_MEMORY_BYTES;
  readonly #listeners = new Set<() => void>();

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

  /** The bytes the cache of `kind` may hold now. */
  budget(kind: MediaMemoryKind): number {
    return Math.floor(this.#limit * SHARES[kind]);
  }

  /** Calls `listener` whenever the limit changes; returns what removes it. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

/** The window's limit and the budgets taken from it. */
export const mediaMemory = new MediaMemory();
