/**
 * The pictures of a storyboard as textures: loaded when a frame needs them, kept while they may
 * be needed again and let go of, the least recently used first, when they are over their budget
 * (half of the studio's memory limit). The pictures a frame shows are never let go of: when those
 * alone are over the budget the frame cannot be drawn, and that is told, not worked around (a
 * picture left out would make the video differ from the storyboard). What is held is reported to
 * `mediaMemory`, so that the caches of decoded frames take their budgets from what is left.
 */

import type { Texture } from 'pixi.js';
import { mediaMemory } from '../media/media-memory.ts';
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

let nextOwner = 0;

export class StoryboardTextures {
  private readonly urlOf: (path: string) => string | null;
  private readonly owner = `storyboard:${nextOwner++}`;
  private readonly entries = new Map<string, Entry>();
  /** Pictures that are missing or cannot be decoded: drawn as nothing, as the game does. */
  private readonly lost = new Set<string>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private held = 0;
  private problemText: string | null = null;
  private destroyed = false;

  /** `urlOf` gives the URL of a picture by its name in the storyboard, or null when the set lacks it. */
  constructor(urlOf: (path: string) => string | null) {
    this.urlOf = urlOf;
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
    const entry = this.entries.get(path);
    if (entry === undefined) return null;
    // Most recently used last.
    this.entries.delete(path);
    this.entries.set(path, entry);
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
    const wanted = [...paths].filter((path) => !this.entries.has(path) && !this.lost.has(path));
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < wanted.length) {
        const path = wanted[next++]!;
        await this.load(path);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, wanted.length) }, worker));
    if (this.destroyed) return;
    this.makeRoom(paths);
    const needed = [...paths].reduce((sum, path) => sum + (this.entries.get(path)?.bytes ?? 0), 0);
    if (needed > this.budget) {
      this.problemText =
        `This storyboard needs ${Math.ceil(needed / MIB)} MiB of pictures at once, and the memory ` +
        `limit allows ${Math.floor(this.budget / MIB)} MiB for them. Raise the memory limit in the settings.`;
      this.tell();
      throw new StoryboardMemoryError(this.problemText);
    }
    if (this.problemText !== null) {
      this.problemText = null;
      this.tell();
    }
  }

  /** Starts loading what a frame shows without waiting (the preview draws what is there meanwhile). */
  request(paths: ReadonlySet<string>): void {
    void this.prepare(paths).catch((error: unknown) => {
      if (!(error instanceof StoryboardMemoryError)) console.error(error);
    });
  }

  private load(path: string): Promise<void> {
    const loading = this.loading.get(path);
    if (loading !== undefined) return loading;
    const url = this.urlOf(path);
    if (url === null) {
      this.lost.add(path);
      return Promise.resolve();
    }
    const made = loadImageTexture(url, 1).then(
      (texture) => {
        if (this.destroyed) {
          // Let go of while it loaded: nothing holds it any more.
          destroyImageTexture(texture);
          return;
        }
        const bytes = texture.source.pixelWidth * texture.source.pixelHeight * 4;
        this.entries.set(path, { texture, bytes });
        this.held += bytes;
        mediaMemory.reserve(this.owner, this.held);
        this.loading.delete(path);
        this.tell();
      },
      () => {
        this.lost.add(path);
        this.loading.delete(path);
      },
    );
    this.loading.set(path, made);
    return made;
  }

  /** Lets go of the least recently used pictures that are not in `keep` while over the budget. */
  private makeRoom(keep: ReadonlySet<string>): void {
    if (this.destroyed) return;
    for (const [path, entry] of this.entries) {
      if (this.held <= this.budget) break;
      if (keep.has(path)) continue;
      this.entries.delete(path);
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
