import type { Texture } from 'pixi.js';
import { mediaMemory } from '../media/media-memory.ts';
import { rasterise } from './shape-raster.ts';
import type { TexturePlan } from './shape-plan.ts';

/**
 * What a texel of a picture costs: RGBA on the GPU and the same on the canvas it was drawn on,
 * which the texture keeps to upload again after the GPU has lost its context.
 */
const BYTES_PER_TEXEL = 8;

export const IDLE_MS = 10_000;

const SWEEP_EVERY_MS = 16;

export const MOST_PER_SWEEP = 8;

interface Entry {
  readonly texture: Texture;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  /** How many views show it. */
  holders: number;
  /** Means nothing while `holders` is not zero. */
  idleSince: number;
}

/** Draws `plan` into `used`, a texture of its size that nothing shows, or into a new one. */
type Draw = (plan: TexturePlan, used: Texture | null) => Texture;

export class ShapeTextures {
  private readonly entries = new Map<string, Entry>();
  /** The pictures no view shows, the one let go of first at the front. */
  private readonly idle = new Map<string, Entry>();
  private held = 0;
  private drawn = 0;
  private lastSweep = Number.NEGATIVE_INFINITY;

  private readonly budget: () => number;
  private readonly draw: Draw;
  private readonly now: () => number;

  constructor(
    budget: () => number,
    draw: Draw = rasterise,
    now: () => number = () => performance.now(),
  ) {
    this.budget = budget;
    this.draw = draw;
    this.now = now;
  }

  /** The caller must {@link release} the picture. */
  acquire(plan: TexturePlan): Texture {
    let entry = this.entries.get(plan.key);
    if (entry === undefined) {
      const { width, height } = plan;
      entry = {
        texture: this.draw(plan, this.takeIdle(width, height)),
        width,
        height,
        bytes: width * height * BYTES_PER_TEXEL,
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

  /**
   * The texture of the picture of exactly this size that nobody has shown for longest. Never a
   * larger one: the same shape in a larger texture is sampled at other coordinates, which turns
   * some pixels by a level.
   */
  private takeIdle(width: number, height: number): Texture | null {
    for (const [key, entry] of this.idle) {
      if (entry.width !== width || entry.height !== height) continue;
      this.forget(key, entry);
      return entry.texture;
    }
    return null;
  }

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
   * {@link MOST_PER_SWEEP} at a time and at most once in a frame: letting go of thousands at once
   * would stall the frame in which the browser reclaims them.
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

  private forget(key: string, entry: Entry): void {
    this.entries.delete(key);
    this.idle.delete(key);
    this.held -= entry.bytes;
  }

  private drop(key: string, entry: Entry): void {
    this.forget(key, entry);
    entry.texture.destroy(true);
  }

  /** The `count` pictures that take most, largest first (for a look at what a style spends on). */
  largest(count: number): { key: string; bytes: number }[] {
    return [...this.entries]
      .map(([key, entry]) => ({ key, bytes: entry.bytes }))
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, count);
  }

  get bytes(): number {
    return this.held;
  }

  /** How many pictures were drawn, those drawn into a used texture too. */
  get made(): number {
    return this.drawn;
  }

  get count(): number {
    return this.entries.size;
  }

  /** The pictures that no view shows are let go of; the others stay. */
  clear(): void {
    for (const [key, entry] of this.idle) this.drop(key, entry);
  }
}

export const shapeTextures = new ShapeTextures(() => mediaMemory.budget('shapes'));
mediaMemory.onChange(() => shapeTextures.trim());
