/**
 * The pictures of a storyboard as textures: loaded when a frame needs them, kept while they may
 * be needed again and let go of, the least recently used first, when they are over their budget
 * (half of the studio's memory limit). The pictures a frame shows are never let go of: when those
 * alone are over the budget the frame cannot be drawn, and that is told, not bypassed (a
 * picture left out would make the video differ from the storyboard). What is held is reported to
 * `mediaMemory`, so that the caches of decoded frames take their budgets from what is left.
 */

import { SCALED_IMAGE_SIDE, fileIndexKey } from '@ord/core';
import type { Texture } from 'pixi.js';
import { mediaMemory } from '../media/media-memory.ts';
import { maxTextureSide } from '../gpu-limits.ts';
import { destroyImageTexture, loadImageTexture } from '../skin-textures.ts';

const MIB = 1024 * 1024;
/** How many pictures are fetched and decoded at once. */
const PARALLEL = 8;

/** The pictures needed for one frame do not fit the memory given to storyboards. */
export class StoryboardMemoryError extends Error {}

interface Entry {
  readonly texture: Texture;
  readonly bytes: number;
}

/** Where a picture is: its URL, or its URL and 2 for an `@2x` file (drawn at half its pixel size). */
export type StoryboardPictureUrl = string | { readonly url: string; readonly scale: 1 | 2 };

/**
 * Finds a picture by the name it is held by (folded, see `fileIndexKey`): where it is, or null
 * when there is no such file. May have to read something first.
 */
export type StoryboardPictureLocator = (
  key: string,
) => StoryboardPictureUrl | null | Promise<StoryboardPictureUrl | null>;

let nextOwner = 0;

export class StoryboardTextures {
  private readonly urlOf: StoryboardPictureLocator;
  private readonly owner = `storyboard:${nextOwner++}`;
  /** The pictures held, by the folded name the set's files are found by (see `fileIndexKey`). */
  private readonly entries = new Map<string, Entry>();
  /** The bytes of every picture loaded so far, held or let go of: what a frame is known to need. */
  private readonly sizes = new Map<string, number>();
  /** The pictures the frame asked for last: not let go of while another frame's are loading. */
  private latest: ReadonlySet<string> = new Set();
  /** Pictures that are missing or cannot be decoded (by folded name): drawn as nothing, as the game does. */
  private readonly lost = new Set<string>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private held = 0;
  private problemText: string | null = null;
  private destroyed = false;

  private readonly maxSide: () => number;

  /**
   * `urlOf` gives the URL of a picture by its name in the storyboard, or null when the set lacks
   * it; `maxSide` the largest side a texture may have on this GPU (a larger picture is scaled down
   * to it, keeping the size it is drawn at).
   */
  constructor(urlOf: StoryboardPictureLocator, maxSide: () => number = maxTextureSide) {
    this.urlOf = urlOf;
    this.maxSide = maxSide;
  }

  /** The bytes the pictures may take now. */
  get budget(): number {
    return Math.floor(mediaMemory.limit / 2);
  }

  /** The bytes of the pictures held. */
  get bytes(): number {
    return this.held;
  }

  /** What is wrong, once it is (the frame being asked for does not fit); null otherwise. */
  get problem(): string | null {
    return this.problemText;
  }

  /** The texture of a picture, or null when it is lost or not loaded yet. */
  texture(path: string): Texture | null {
    const key = fileIndexKey(path);
    const entry = this.entries.get(key);
    if (entry === undefined) return null;
    // Most recently used last.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.texture;
  }

  /** Calls `listener` whenever a picture was loaded or `problem` changed; returns what removes it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Loads the pictures that are not held and lets go of others to make room; settles when all of
   * `paths` are held (or lost). Rejects with `StoryboardMemoryError` when they do not fit.
   */
  async prepare(paths: ReadonlySet<string>): Promise<void> {
    // One picture named in two ways ("a.png", "A.PNG") is one file of the set, held once.
    const keys = new Set([...paths].map(fileIndexKey));
    this.latest = keys;
    // What the frame is known to need is checked before anything is loaded, so a frame that does
    // not fit is refused without first taking all of it (pictures never loaded count once they
    // are).
    this.check(keys);
    const wanted = [...keys].filter((key) => !this.entries.has(key) && !this.lost.has(key));
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < wanted.length) {
        const key = wanted[next++]!;
        await this.load(key);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, wanted.length) }, worker));
    if (this.destroyed) return;
    this.makeRoom(keys);
    this.check(keys);
    if (this.problemText !== null) {
      this.problemText = null;
      this.tell();
    }
  }

  /** Refuses `keys` with `StoryboardMemoryError` when the pictures known of them are over the budget. */
  private check(keys: ReadonlySet<string>): void {
    const needed = [...keys].reduce((sum, key) => sum + (this.sizes.get(key) ?? 0), 0);
    if (needed <= this.budget) return;
    this.problemText =
      `This storyboard needs ${Math.ceil(needed / MIB)} MiB of pictures at once, and the memory ` +
      `limit allows ${Math.floor(this.budget / MIB)} MiB for them. Raise the memory limit in the settings.`;
    this.tell();
    throw new StoryboardMemoryError(this.problemText);
  }

  /** Starts loading what a frame shows without waiting (the preview draws what is there meanwhile). */
  request(paths: ReadonlySet<string>): void {
    void this.prepare(paths).catch((error: unknown) => {
      if (!(error instanceof StoryboardMemoryError)) console.error(error);
    });
  }

  private load(key: string): Promise<void> {
    const loading = this.loading.get(key);
    if (loading !== undefined) return loading;
    const found = this.urlOf(key);
    if (found === null) {
      this.lost.add(key);
      return Promise.resolve();
    }
    const start = (where: StoryboardPictureUrl | null): Promise<Texture> => {
      if (where === null) throw new Error(`No file for the storyboard picture ${key}`);
      const { url, scale } = typeof where === 'string' ? { url: where, scale: 1 } : where;
      return loadImageTexture(url, scale, this.maxSide(), SCALED_IMAGE_SIDE);
    };
    // A location known at once is loaded at once; one that has to be read first, when it is.
    const made = (found instanceof Promise ? found.then(start) : start(found)).then(
      (texture) => {
        if (this.destroyed) {
          // Let go of while it loaded: nothing holds it any more.
          destroyImageTexture(texture);
          return;
        }
        const bytes = texture.source.pixelWidth * texture.source.pixelHeight * 4;
        this.entries.set(key, { texture, bytes });
        this.sizes.set(key, bytes);
        this.held += bytes;
        mediaMemory.reserve(this.owner, this.held);
        this.loading.delete(key);
        this.tell();
      },
      () => {
        this.lost.add(key);
        this.loading.delete(key);
      },
    );
    this.loading.set(key, made);
    return made;
  }

  /**
   * Lets go of the least recently used pictures while over the budget, but not those in `keep` nor
   * those of the latest frame asked for (which may still be loading in another call).
   */
  private makeRoom(keep: ReadonlySet<string>): void {
    if (this.destroyed) return;
    for (const [key, entry] of this.entries) {
      if (this.held <= this.budget) break;
      if (keep.has(key) || this.latest.has(key)) continue;
      this.entries.delete(key);
      this.held -= entry.bytes;
      destroyImageTexture(entry.texture);
    }
    mediaMemory.reserve(this.owner, this.held);
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** Lets go of every picture and of what is reported for them; pictures still loading are let go of when they come. */
  destroy(): void {
    this.destroyed = true;
    for (const entry of this.entries.values()) destroyImageTexture(entry.texture);
    this.entries.clear();
    this.held = 0;
    mediaMemory.reserve(this.owner, 0);
    this.listeners.clear();
  }
}
