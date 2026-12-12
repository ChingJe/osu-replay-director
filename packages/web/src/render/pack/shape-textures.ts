/**
 * The pictures of the shapes a style pack draws smooth (see `shape-plan.ts`), kept by what they
 * show: a shape that is drawn again with the same look (a hundred leaderboard rows with one
 * plate, the same shape in the next frame or after a seek) takes the picture it already has. A
 * picture a shape in a view shows is held until the view lets go of it. Of the others, the ones
 * nobody showed for a few seconds go a few at a time, and when the pictures are over their share
 * of the media memory (`mediaMemory`) the ones not shown for longest go at once, so that a shape
 * that grows frame after frame leaves no trail of pictures.
 */

import type { Texture } from 'pixi.js';
import { mediaMemory } from '../media/media-memory.ts';
import { rasterise } from './shape-raster.ts';
import type { TexturePlan } from './shape-plan.ts';

/**
 * What a texel of a picture costs: RGBA on the GPU and the same on the canvas it was drawn on,
 * which the texture keeps to upload again after the GPU has lost its context.
 */
const BYTES_PER_TEXEL = 8;

/** How long a picture nobody shows is kept for a shape that draws it again, milliseconds. */
export const IDLE_MS = 10_000;

/** The least time between two looks for idle pictures, milliseconds: about a frame. */
const SWEEP_EVERY_MS = 16;

/** The most idle pictures let go of by one look, so that a thousand of them go over many frames. */
export const MOST_PER_SWEEP = 8;

interface Entry {
  readonly texture: Texture;
  readonly bytes: number;
  /** How many views show it. */
  holders: number;
  /** When the last view let go of it (while `holders` is zero). */
  idleSince: number;
}

export class ShapeTextures {
  private readonly entries = new Map<string, Entry>();
  /** The pictures no view shows, the one let go of first at the front. */
  private readonly idle = new Map<string, Entry>();
  private held = 0;
  private drawn = 0;
  private lastSweep = Number.NEGATIVE_INFINITY;

  private readonly budget: () => number;
  private readonly make: (plan: TexturePlan) => Texture;
  private readonly now: () => number;

  constructor(
    budget: () => number,
    make: (plan: TexturePlan) => Texture = rasterise,
    now: () => number = () => performance.now(),
  ) {
    this.budget = budget;
    this.make = make;
    this.now = now;
  }

  /** The picture of `plan`, made when there is none; the caller must {@link release} it. */
  acquire(plan: TexturePlan): Texture {
    let entry = this.entries.get(plan.key);
    if (entry === undefined) {
      entry = {
        texture: this.make(plan),
        bytes: plan.width * plan.height * BYTES_PER_TEXEL,
        holders: 0,
        idleSince: 0,
      };
      this.held += entry.bytes;
      this.drawn++;
      this.entries.set(plan.key, entry);
    } else if (entry.holders === 0) {
      this.idle.delete(plan.key);
    }
    entry.holders++;
    this.trim();
    this.sweep();
    return entry.texture;
  }

  /** Lets go of a picture acquired by its `key`. */
  release(key: string): void {
    const entry = this.entries.get(key);
    if (entry === undefined || entry.holders === 0) return;
    entry.holders--;
    if (entry.holders === 0) {
      entry.idleSince = this.now();
      this.idle.set(key, entry);
    }
    this.trim();
    this.sweep();
  }

  /** Lets go of the pictures nobody shows, oldest first, until the rest are within the budget. */
  trim(): void {
    const room = this.budget();
    for (const [key, entry] of this.idle) {
      if (this.held <= room) return;
      this.drop(key, entry);
    }
  }

  /**
   * Lets go of the pictures nobody has shown for {@link IDLE_MS}, oldest first, at most
   * {@link MOST_PER_SWEEP} at a time and at most once in a frame: a shape that changes size in
   * every frame leaves two pictures a frame, and letting go of thousands at once would stall the
   * frame in which the browser reclaims them. It runs when a picture is taken or let go of, so
   * nothing runs while nothing is drawn.
   */
  private sweep(): void {
    if (this.idle.size === 0) return;
    const now = this.now();
    if (now - this.lastSweep < SWEEP_EVERY_MS) return;
    this.lastSweep = now;
    let left = MOST_PER_SWEEP;
    for (const [key, entry] of this.idle) {
      if (left === 0 || now - entry.idleSince < IDLE_MS) return;
      left--;
      this.drop(key, entry);
    }
  }

  private drop(key: string, entry: Entry): void {
    this.entries.delete(key);
    this.idle.delete(key);
    this.held -= entry.bytes;
    entry.texture.destroy(true);
  }

  /** The `count` pictures that take most, largest first (for a look at what a style spends on). */
  largest(count: number): { key: string; bytes: number }[] {
    return [...this.entries]
      .map(([key, entry]) => ({ key, bytes: entry.bytes }))
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, count);
  }

  /** What the pictures take, bytes. */
  get bytes(): number {
    return this.held;
  }

  /** How many pictures were drawn since the cache was made: the cost of an animation, for the checks of it. */
  get made(): number {
    return this.drawn;
  }

  /** How many pictures are kept. */
  get count(): number {
    return this.entries.size;
  }

  /** The pictures that no view shows are let go of; the others stay. */
  clear(): void {
    for (const [key, entry] of this.idle) this.drop(key, entry);
  }
}

/** The page's pictures of shapes, within the `shapes` share of the media memory. */
export const shapeTextures = new ShapeTextures(() => mediaMemory.budget('shapes'));
mediaMemory.onChange(() => shapeTextures.trim());
