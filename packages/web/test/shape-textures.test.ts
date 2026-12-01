/**
 * The cache of the pictures of smooth shapes: a picture is made once for a key, kept while a view
 * shows it, and of the others the least recently used go first when they are over the budget.
 */
import type { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { planShape } from '../src/render/pack/shape-plan.ts';
import type { BoxShape, TexturePlan } from '../src/render/pack/shape-plan.ts';
import { ShapeTextures } from '../src/render/pack/shape-textures.ts';

const RED = { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } as const;

/** A plan of a box `width` wide and 10 high at density 1: `(width + 2) * 12 * 8` bytes. */
function plan(width: number): TexturePlan {
  const shape: BoxShape = {
    kind: 'box',
    width,
    height: 10,
    radius: [2, 2, 2, 2],
    fill: RED,
    stroke: null,
    shadow: null,
  };
  return planShape(shape, 1);
}

function cache(budget: number) {
  const made: string[] = [];
  const destroyed: string[] = [];
  const textures = new ShapeTextures(
    () => budget,
    (wanted) => {
      made.push(wanted.key);
      return {
        label: wanted.key,
        destroy: () => destroyed.push(wanted.key),
      } as unknown as Texture;
    },
  );
  return { textures, made, destroyed };
}

const BYTES = (width: number): number => (width + 2) * 12 * 8;

describe('the pictures of smooth shapes', () => {
  it('makes one picture for a key, however many views show it', () => {
    const { textures, made } = cache(1e9);
    const first = textures.acquire(plan(20));
    expect(textures.acquire(plan(20))).toBe(first);
    expect(made).toHaveLength(1);
    expect(textures.count).toBe(1);
    expect(textures.bytes).toBe(BYTES(20));
  });

  it('counts the pictures it drew: one that went and is needed again is drawn again', () => {
    const { textures } = cache(1);
    textures.acquire(plan(20));
    textures.acquire(plan(20));
    expect(textures.made).toBe(1);
    textures.release(plan(20).key);
    textures.release(plan(20).key);
    // Over the budget with nobody showing it: gone, and drawn anew when asked for.
    textures.acquire(plan(20));
    expect(textures.made).toBe(2);
  });

  it('keeps a picture that nobody shows while it is within the budget, to be taken again', () => {
    const { textures, made, destroyed } = cache(1e9);
    const first = textures.acquire(plan(20));
    textures.release(plan(20).key);
    expect(destroyed).toEqual([]);
    expect(textures.acquire(plan(20))).toBe(first);
    expect(made).toHaveLength(1);
  });

  it('lets go of the least recently used pictures nobody shows when over the budget', () => {
    const { textures, destroyed } = cache(BYTES(21) + BYTES(22) + 10);
    const keys = [20, 21, 22].map((width) => plan(width).key);
    for (const width of [20, 21, 22]) {
      textures.acquire(plan(width));
      textures.release(plan(width).key);
    }
    // The first of the three is the oldest, and goes when the third is added.
    expect(destroyed).toEqual([keys[0]]);
    expect(textures.count).toBe(2);
    // Taking the second again makes it the most recent: of the two, the third goes first (and
    // the second too, for the room the fourth needs).
    textures.acquire(plan(21));
    textures.release(plan(21).key);
    textures.acquire(plan(23));
    textures.release(plan(23).key);
    expect(destroyed).toEqual([keys[0], keys[2], keys[1]]);
  });

  it('never lets go of a picture a view shows, whatever the budget', () => {
    const { textures, destroyed } = cache(1);
    textures.acquire(plan(20));
    textures.acquire(plan(30));
    expect(destroyed).toEqual([]);
    expect(textures.count).toBe(2);
    // When a view lets go of it, it goes at once: nothing is left to be kept.
    textures.release(plan(20).key);
    expect(destroyed).toEqual([plan(20).key]);
    textures.release(plan(30).key);
    expect(textures.bytes).toBe(0);
  });

  it('holds a picture for as many views as asked for it', () => {
    const { textures, destroyed } = cache(1);
    textures.acquire(plan(20));
    textures.acquire(plan(20));
    textures.release(plan(20).key);
    expect(destroyed).toEqual([]);
    textures.release(plan(20).key);
    expect(destroyed).toEqual([plan(20).key]);
    // A picture released twice, or one that was never made, changes nothing.
    textures.release(plan(20).key);
    textures.release('nothing');
    expect(textures.count).toBe(0);
  });

  it('goes down to a lower budget at the next trim', () => {
    let budget = 1e9;
    const destroyed: string[] = [];
    const textures = new ShapeTextures(
      () => budget,
      (wanted) => ({ destroy: () => destroyed.push(wanted.key) }) as unknown as Texture,
    );
    for (const width of [20, 21, 22]) {
      textures.acquire(plan(width));
      textures.release(plan(width).key);
    }
    expect(destroyed).toEqual([]);
    budget = BYTES(22);
    textures.trim();
    expect(textures.count).toBe(1);
    expect(textures.bytes).toBeLessThanOrEqual(budget);
  });

  it('lets go of every picture nobody shows when cleared', () => {
    const { textures, destroyed } = cache(1e9);
    textures.acquire(plan(20));
    textures.acquire(plan(21));
    textures.release(plan(21).key);
    textures.clear();
    expect(destroyed).toEqual([plan(21).key]);
    expect(textures.count).toBe(1);
  });
});
