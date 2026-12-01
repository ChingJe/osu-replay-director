/**
 * The pictures of the shapes a style pack draws smooth (see `shape-plan.ts`), kept by what they
 * show: a shape that is drawn again with the same look (a hundred leaderboard rows with one
 * plate, the same shape in the next frame or after a seek) takes the picture it already has. A
 * picture a shape in a view shows is held until the view lets go of it; of the others, the ones
 * not used for longest go first when the pictures are over their share of the media memory
 * (`mediaMemory`), so that a shape that grows frame after frame leaves no trail of pictures.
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

interface Entry {
  readonly texture: Texture;
  readonly bytes: number;
  /** How many views show it. */
  holders: number;
}

export class ShapeTextures {
  /** In order of use, the least recently used first. */
  private readonly entries = new Map<string, Entry>();
  private held = 0;
  private drawn = 0;

  private readonly budget: () => number;
  private readonly make: (plan: TexturePlan) => Texture;

  constructor(budget: () => number, make: (plan: TexturePlan) => Texture = rasterise) {
    this.budget = budget;
    this.make = make;
  }

  /** The picture of `plan`, made when there is none; the caller must {@link release} it. */
  acquire(plan: TexturePlan): Texture {
    let entry = this.entries.get(plan.key);
    if (entry === undefined) {
      entry = {
        texture: this.make(plan),
        bytes: plan.width * plan.height * BYTES_PER_TEXEL,
        holders: 0,
      };
      this.held += entry.bytes;
      this.drawn++;
    } else {
      // Most recently used goes last.
      this.entries.delete(plan.key);
    }
    this.entries.set(plan.key, entry);
    entry.holders++;
    this.trim();
    return entry.texture;
  }

  /** Lets go of a picture acquired by its `key`. */
  release(key: string): void {
    const entry = this.entries.get(key);
    if (entry === undefined || entry.holders === 0) return;
    entry.holders--;
    this.trim();
  }

  /** Lets go of the pictures nobody shows, oldest first, until the rest are within the budget. */
  trim(): void {
    const room = this.budget();
    if (this.held <= room) return;
    for (const [key, entry] of this.entries) {
      if (this.held <= room) return;
      if (entry.holders > 0) continue;
      this.entries.delete(key);
      this.held -= entry.bytes;
      entry.texture.destroy(true);
    }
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
    for (const [key, entry] of this.entries) {
      if (entry.holders > 0) continue;
      this.entries.delete(key);
      this.held -= entry.bytes;
      entry.texture.destroy(true);
    }
  }
}

/** The page's pictures of shapes, within the `shapes` share of the media memory. */
export const shapeTextures = new ShapeTextures(() => mediaMemory.budget('shapes'));
mediaMemory.onChange(() => shapeTextures.trim());
